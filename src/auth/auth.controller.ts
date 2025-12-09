import { Controller, Post, Body, Get, UseGuards, Req, HttpException, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse, ApiBody } from '@nestjs/swagger';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { VcProxyService } from '../vc/vc.proxy.service';
import { DIDAuthGuard } from './guard/did-auth-guard';
import { VCDto } from 'src/vc/dto/grpc-vc-req.dto';
import { Public } from './decorator/public.decorator';
import { TokenService } from './services/token.service';
import { ConfigService } from '@nestjs/config';
import { envVariableKeys } from 'src/common/const/env.const';
import { SpringProxyService } from 'src/spring/spring.proxy.service';
import { VCErrorCode } from 'src/common/const/vc-error-codes';
import { ChallengeRequestDto, ChallengeResponseDto } from './dto/challenge.dto';
import { LoginRequestDto, LoginResponseDto } from './dto/login.dto';
import { ProfileResponseDto, LogoutResponseDto } from './dto/profile.dto';
import { RefreshRequestDto, RefreshResponseDto } from './dto/refresh.dto';

@ApiTags('Authentication')
@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly vcProxyService: VcProxyService,
    private readonly tokenService: TokenService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Step 1: Challenge 요청 (로그인 시작)
   * API Gateway 인증을 위한 challenge-response 방식
   * VP 서명 데이터도 함께 반환
   */
  @Post('challenge')
  @ApiOperation({
    summary: 'Step 1: Get Challenge for Wallet Signature',
  })
  @ApiBody({ type: ChallengeRequestDto })
  @ApiResponse({
    status: 200,
    description: 'Challenge and VP signing data successfully generated',
    type: ChallengeResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Invalid wallet address format',
  })
  async getChallenge(@Body() dto: ChallengeRequestDto) {
    const challenge = await this.authService.createChallenge(dto.walletAddress);

    // VCs 가져오기 (VP 생성용)
    const vcsResponse = await this.vcProxyService.getVCsByWallet({
      walletAddress: dto.walletAddress
    }).catch(() => ({ success: false, data: { vcs: [] } }));
    const vcs = vcsResponse.data?.vcs || [];

    // VC가 없으면 VP 서명 데이터 없이 반환
    if (vcs.length === 0) {
      return {
        success: true,
        challenge,
        vpSigningData: null,
        message: 'Sign this challenge with your wallet (no VCs found, VP will not be created)',
        expiresIn: 300, // 5 minutes
      };
    }

    // VP 서명 데이터 준비
    const vpSigningData = this.authService.prepareVPSigning({
      holder: dto.walletAddress,
      verifiableCredentials: vcs.map((vc: any) => vc.vcJwt),
      audience: this.configService.get<string>(envVariableKeys.springurl) || 'http://localhost:8080',
      purpose: 'authentication',
    });

    return {
      success: true,
      challenge,
      vpSigningData, // VP 서명 데이터 추가
      message: 'Sign both challenge and VP message with your wallet',
      expiresIn: 300, // 5 minutes
    };
  }

  /**
   * Step 2: 서명 검증 및 로그인 (API Gateway 인증)
   * API Gateway 세션 생성 + VP 생성 (vpSignature 필요)
   */
  @Post('login')
  @ApiOperation({
    summary: 'Step 2: Login with Wallet Signature and VP',
  })
  @ApiBody({ type: LoginRequestDto })
  @ApiResponse({
    status: 200,
    description: 'Login successful - tokens and profile returned',
    type: LoginResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid signature or challenge expired',
  })
  async login(@Body() dto: LoginRequestDto) {
    try {
      // 1. 지갑 서명 검증
      const isValid = await this.authService.verifySignature(
        dto.walletAddress,
        dto.challenge,
        dto.signature
      );

      if (!isValid) {
        throw new HttpException('Invalid signature', HttpStatus.UNAUTHORIZED);
      }

      // 2. 가디언 정보 가져오기 async로 (VC Service 사용 가능 시)
      const guardianInfoResponse = await this.vcProxyService.getGuardianInfo({
        walletAddress: dto.walletAddress
      }).catch((error) => {
        // VC Service 에러 시 null 반환 (로그인은 계속 진행)
        return null;
      });

      // VC Service 에러 체크 및 데이터 추출
      // GUARDIAN_NOT_FOUND는 정상 케이스 (아직 등록하지 않은 사용자)
      let guardianInfo = null;
      if (guardianInfoResponse) {
        if (!guardianInfoResponse.success) {
          // 에러 응답인 경우
          if (guardianInfoResponse.errorCode === VCErrorCode.GUARDIAN_NOT_FOUND) {
            // GUARDIAN_NOT_FOUND - 정상 케이스
            guardianInfo = null;
          } else {
            // 다른 에러 - 예외 발생
            throw new Error(
              `Server Error: VC Service 에러 - ${guardianInfoResponse.errorCode}: ${guardianInfoResponse.errorMessage}`
            );
          }
        } else {
          // 성공 응답인 경우 data 추출
          guardianInfo = guardianInfoResponse.data || null;
        }
      }

      // 3. 모든 VC에 대한 하나의 VP 생성
      const vcsResponse = await this.vcProxyService.getVCsByWallet({
        walletAddress: dto.walletAddress
      }).catch(() => ({ success: false, data: { vcs: [] } }));
      const vcs = vcsResponse.data?.vcs || [];

      // 4. API GateWay를 위한 접근 Access Token 발급
      const accessToken = await this.authService.createAccessToken({
        address: dto.walletAddress,
        isGuardian: !!guardianInfo,
        vcCount: vcs.length,
      });

      // VC가 없거나 VP 서명이 없는 경우
      if(vcs.length === 0 || !dto.vpSignature || !dto.vpMessage) {
        const refreshToken = await this.authService.createRefreshToken(dto.walletAddress);

        await this.tokenService.setVPForToken(accessToken, "EMPTY", 86400); // 24 hours

        return {
        success: true,
        accessToken,
        refreshToken,
        vpJwt: "EMPTY",
        profile: {
          walletAddress: dto.walletAddress,
          guardianInfo,
          vcCount: vcs.length,
        },
        message: '로그인이 성공했습니다!! (No VP created)',
      };
      }

      // 5. VP 생성 (클라이언트가 서명한 VP 메시지 사용)
      const vp = await this.authService.createVPWithSignature({
        holder: dto.walletAddress,
        signature: dto.vpSignature, // VP 전용 서명 사용
        message: dto.vpMessage,
        verifiableCredentials: vcs.map((vc: any) => vc.vcJwt),
        signedData: dto.vpSignedData, // 클라이언트가 서명한 정확한 데이터
      });

      // 6. VP 세션 Redis에 저장
      await this.tokenService.setVPForToken(accessToken, vp.jwt, 86400); // 24 hours

      // 7. API GateWay를 위한 접근 Refresh Token 발급
      const refreshToken = await this.authService.createRefreshToken(dto.walletAddress);

      return {
        success: true,
        accessToken,
        refreshToken,
        vpJwt: vp.jwt, // VP included in login response
        profile: {
          walletAddress: dto.walletAddress,
          guardianInfo,
          vcCount: vcs.length,
        },
        message: '로그인이 성공했습니다!!',
      };
    } catch (error) {
      throw new HttpException(
        error.message || '로그인 실패',
        HttpStatus.UNAUTHORIZED
      );
    }
  }

  /**
   * 사용자 프로필 조회 (로그인 후)
   */
  @Get('profile')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get User Profile',
  })
  @ApiResponse({
    status: 200,
    description: 'Profile successfully retrieved',
    type: ProfileResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token',
  })
  async getProfile(@Req() req: Request) {
    const walletAddress = req.user?.address;

    // Get guardian info
    const guardianInfoResponse = await this.vcProxyService.getGuardianInfo({
      walletAddress
    }).catch(() => null);

    // Extract data from VCResponse format
    const guardianInfo = guardianInfoResponse?.success && guardianInfoResponse.data
      ? guardianInfoResponse.data
      : null;

    // Get all VCs
    /**
      petDID,
      vcJwt,
      vcType,
      createdAt,
     */
    const response = await this.vcProxyService.getVCsByWallet({
      walletAddress
    }).catch(() => ({ success: false, data: { vcs: [] } }));
    const vcs = response.data?.vcs || [];

    // Get pets
    const petVCs = vcs.filter((vc: VCDto) => vc.vcType === 'GuardianIssuedPetVC');

    const pets = petVCs.map((vc: any) => {
      // JWT 파싱 (vcJwt에서 payload 추출)
      let credentialSubject = vc.credentialSubject;
      let issuanceDate = vc.issuanceDate;

      if (!credentialSubject && vc.vcJwt) {
        try {
          // JWT는 "header.payload.signature" 형식
          const parts = vc.vcJwt.split('.');
          if (parts.length === 3) {
            // base64url → base64 변환
            const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            const payload = JSON.parse(Buffer.from(base64, 'base64').toString());
            credentialSubject = payload.vc?.credentialSubject;
            issuanceDate = payload.nbf ? new Date(payload.nbf * 1000).toISOString() : vc.createdAt;
          }
        } catch (err) {
          // JWT parsing failed
        }
      }

      return {
        petDID: credentialSubject?.id || vc.petDID,
        name: credentialSubject?.petName || credentialSubject?.name,
        species: credentialSubject?.specifics || credentialSubject?.species,
        issuedAt: issuanceDate,
      };
    });

    return {
      success: true,
      profile: {
        did: `did:ethr:besu:${walletAddress}`,
        walletAddress,
        isGuardian: !!guardianInfo,
        guardianInfo,
        credentials: {
          total: vcs.length,
          pets: petVCs.length,
          identity: vcs.filter((vc: any) => vc.vcType === 'IdentityCard').length,
        },
        pets,
      },
    };
  }

  /**
   * Logout current session (revoke current token + VP)
   */
  @Post('logout')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Logout Current Session',
  })
  @ApiResponse({
    status: 200,
    description: 'Current session logged out successfully',
    type: LogoutResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token',
  })
  async logout(@Req() req: Request) {
    const token = req.headers.authorization?.replace('Bearer ', '');

    if (token) {
      // Revoke current session (token + VP + VP verification cache)
      await this.tokenService.blockToken(token);
      await this.tokenService.deleteVPForToken(token);
      await this.tokenService.deleteCachedVPVerification(token); // 캐시도 삭제
    }

    return {
      success: true,
      message: 'Current session logged out successfully',
    };
  }

  /**
   * Logout all sessions for this address (revoke all tokens + VPs)
   */
  @Post('logout-all')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Logout All Sessions',
  })
  @ApiResponse({
    status: 200,
    description: 'All sessions logged out successfully',
    type: LogoutResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token',
  })
  async logoutAll(@Req() req: Request) {
    const walletAddress = req.user?.address;

    // Revoke all sessions for this address
    await this.tokenService.blockAllTokensByAddress(walletAddress);

    return {
      success: true,
      message: 'All sessions logged out successfully',
    };
  }

  /**
   * Refresh access token using refresh token
   */
  @Post('refresh')
  @Public()
  @ApiOperation({
    summary: 'Refresh Access Token',
  })
  @ApiBody({ type: RefreshRequestDto })
  @ApiResponse({
    status: 200,
    description: 'Token refreshed successfully - new access token issued',
    type: RefreshResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired refresh token',
  })
  async refresh(@Body() dto: RefreshRequestDto) {
    try {
      // 1. Validate refresh token
      const decoded = await this.authService.validateRefreshToken(dto.refreshToken);

      if (!decoded) {
        throw new HttpException('Invalid or expired refresh token', HttpStatus.UNAUTHORIZED);
      }

      const walletAddress = decoded.address;

      // 2. Get guardian info (same as login)
      const guardianInfoResponse = await this.vcProxyService.getGuardianInfo({
        walletAddress
      }).catch(() => null);

      let guardianInfo = null;
      if (guardianInfoResponse) {
        if (!guardianInfoResponse.success) {
          if (guardianInfoResponse.errorCode !== VCErrorCode.GUARDIAN_NOT_FOUND) {
            throw new Error(
              `VC Service error - ${guardianInfoResponse.errorCode}: ${guardianInfoResponse.errorMessage}`
            );
          }
        } else {
          guardianInfo = guardianInfoResponse.data || null;
        }
      }

      // 3. Get VCs
      const vcsResponse = await this.vcProxyService.getVCsByWallet({
        walletAddress
      }).catch(() => ({ success: false, data: { vcs: [] } }));
      const vcs = vcsResponse.data?.vcs || [];

      // 4. Create new access token
      const accessToken = await this.authService.createAccessToken({
        address: walletAddress,
        isGuardian: !!guardianInfo,
        vcCount: vcs.length,
      });

      // 5. Handle VP - if no VCs, store EMPTY
      if (vcs.length === 0) {
        await this.tokenService.setVPForToken(accessToken, "EMPTY", 86400);

        return {
          success: true,
          accessToken,
          refreshToken: dto.refreshToken, // Return same refresh token
          message: 'Token refreshed successfully (no VCs)',
        };
      }

      // 6. If VCs exist, we need to create VP but we don't have the signature
      // For refresh endpoint, we'll store EMPTY and user should re-login for full VP
      await this.tokenService.setVPForToken(accessToken, "EMPTY", 86400);

      return {
        success: true,
        accessToken,
        refreshToken: dto.refreshToken, // Return same refresh token
        message: 'Token refreshed successfully. VP was reset - re-login for full VP if needed.',
      };
    } catch (error) {
      throw new HttpException(
        error.message || 'Failed to refresh token',
        HttpStatus.UNAUTHORIZED
      );
    }
  }
}