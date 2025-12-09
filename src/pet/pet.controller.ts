// api-gateway/src/pet/pet.controller.ts
import { Controller, Get, Post, Body, Param, UseGuards, Req, BadRequestException, HttpStatus, HttpException, Patch, Delete } from '@nestjs/common';
import { Request } from 'express';
import { PetService } from './pet.service';
import { CreatePetDto } from './dto/create-pet.dto';
import { PrepareTransferDto, AcceptTransferDto, VerifyTransferResponseDto } from './dto/transfer-pet.dto';
import { DIDAuthGuard, IS_PUBLIC_KEY } from 'src/auth/guard/did-auth-guard';
import { VcProxyService } from 'src/vc/vc.proxy.service';
import { VcService } from 'src/vc/vc.service';
import { VcQueueService } from 'src/vc/vc-queue.service';
import { NoseEmbedderProxyService } from 'src/nose-embedding/nose-embedding.proxy.service';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiConsumes, ApiResponse } from '@nestjs/swagger';
import { ethers } from 'ethers';
import { PetDataDto } from 'src/vc/dto/pet-data.dto';
import { TranferImageUrlDto } from './dto/transfer-noseprint-validate.dto';
import { CommonService } from 'src/common/common.service';
import { GuardianService } from 'src/guardian/guardian.service';
import { BlockchainService } from 'src/blockchain/blockchain.service';
import { ConfigService } from '@nestjs/config';
import { SpringService } from 'src/spring/spring.service';
import { Public } from '../auth/decorator/public.decorator';
import { IndexerProxyService } from 'src/indexer/indexer.proxy.service';
import { RedisService } from 'src/common/redis/redis.service';
import { ChatGateway } from 'src/chat/chat.gateway';
import { SpringAuthGuard } from 'src/auth/guard/spring-auth-guard';

@ApiTags('Pet')
@ApiBearerAuth('access-token')
@Controller('/api/pet')
export class PetController {
  constructor(
    private readonly petService: PetService,
    private readonly vcProxyService: VcProxyService,
    private readonly vcService: VcService,
    private readonly vcQueueService: VcQueueService,
    private readonly noseEmbedderService: NoseEmbedderProxyService,
    private readonly commonService: CommonService,
    private readonly guardianService: GuardianService,
    private readonly blockchainService: BlockchainService,
    private readonly configService: ConfigService,
    private readonly springService: SpringService,
    private readonly indexerProxyService: IndexerProxyService,
    private readonly redisService: RedisService,
    private readonly chatGateway: ChatGateway,
  ) {}


  /**
   * Step 2: 펫 등록 준비 - Feature vector 추출 및 서명 데이터 준비 (블록체인 등록 전)
   *
   * 플로우:
   * 1. Nose image → Feature vector 추출 → petDID 계산
   * 2. Pet 등록 tx data + Guardian Link tx data + VC signing data 반환
   * 3. 클라이언트가 세 개 서명
   * 4. POST /pet/register로 서명 제출 → 백그라운드 처리
   */
  @Post('prepare-registration')
  @UseGuards(DIDAuthGuard)
  @ApiOperation({
    summary: 'Step 1: Prepare Pet Registration - Generate Signing Data',
  })
  @ApiResponse({
    status: 200,
    description: 'Signing data prepared successfully',
    schema: {
      example: {
        success: true,
        petDID: 'did:ethr:besu:0x1234567890abcdef...',
        message: 'Sign all three transactions and submit to POST /pet/register',
        petRegistrationTxData: {
          to: '0x...',
          data: '0x...',
          from: '0x...',
          gasLimit: '3000000',
          gasPrice: '0',
          value: '0'
        },
        guardianLinkTxData: {
          to: '0x...',
          data: '0x...',
          from: '0x...',
          gasLimit: '3000000',
          gasPrice: '0',
          value: '0'
        },
        vcSigningData: {
          message: {
            vcType: 'GuardianIssuedPetVC',
            sub: 'did:ethr:besu:0x...',
            guardian: '0x...',
            biometricHash: '0x...',
            petData: {},
            issuedAt: '2025-10-25T12:00:00Z',
            nonce: 'abc123'
          },
          messageHash: '0x...'
        },
        nextStep: 'Sign petRegistrationTx, guardianLinkTx, and vcMessageHash, then call POST /pet/register with all signatures'
      }
    }
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Guardian not registered, image not found, or ML extraction failed'
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token'
  })
  async prepareRegistration(
    @Req() req: Request,
    @Body() dto: CreatePetDto
  ) {
    const guardianAddress = req.user?.address;

    // 1. 보호자 등록 여부 확인
    const guardianInfo = await this.vcProxyService.updateGuardianInfo({
      walletAddress: guardianAddress,
    }).catch(() => null);

    if (!guardianInfo) {
      return {
        success: false,
        error: '가디언이 등록되지 않았습니다. 먼저 등록해주세요!'
      };
    }

    // 2. 비문 이미지 확인
    if (!dto.noseImage) {
      throw new BadRequestException('비문 이미지가 필요합니다.');
    }

    // 3. S3 temp 폴더에서 비문 이미지 가져오기
    let noseImageBuffer: Buffer;
    try {
      noseImageBuffer = await this.commonService.getFileFromTemp(dto.noseImage);
      console.log(123123)
    } catch (error) {
      console.error('S3에서 비문 이미지 가져오기 실패:', error);
      throw new BadRequestException('비문 이미지를 찾을 수 없습니다.');
    }

    // 4. 파일명에서 이미지 포맷 추출
    const fileExtension = dto.noseImage.split('.').pop()?.toLowerCase();
    const imageFormat = fileExtension === 'jpg' ? 'jpeg' : fileExtension;

    if (!['jpeg', 'png'].includes(imageFormat)) {
      throw new BadRequestException('Invalid file type. Only JPEG and PNG are allowed');
    }

    let featureVector: number[];
    let featureVectorHash: string;
    console.log(123123)
    
    try {
      const mlResult = await this.noseEmbedderService.extractNoseVector(
        noseImageBuffer,
        imageFormat
      );

      if (!mlResult.success) {
        throw new BadRequestException(mlResult.errorMessage || 'Failed to extract nose vector');
      }

      featureVector = mlResult.vector;
      featureVectorHash = ethers.keccak256(
        ethers.toUtf8Bytes(JSON.stringify(featureVector))
      );
    } catch (error) {
      console.error('ML 서버 비문 추출 실패:', error);
      throw new BadRequestException('비문 추출에 실패했습니다. 이미지를 확인해주세요.');
    }

    // 3. PetDID 생성
    const didMethod = process.env.DIDMETHOD || 'ethr';
    const didNetwork = process.env.DIDNETWORK || 'besu';
    const petDID = `did:${didMethod}:${didNetwork}:${featureVectorHash}`;

    // 4. Pet 등록 트랜잭션 데이터 준비
    const petTxData = await this.petService.prepareRegisterPetDIDTx(
      petDID,
      featureVectorHash,
      dto.modelServerReference || 'model-server-ref',
      dto.sampleCount || 1,
      dto.specifics,
      '0' // metadataURI
    );

    // 5. Guardian Link 트랜잭션 데이터 준비
    const guardianLinkTxData = await this.guardianService.prepareLinkPetTx(
      guardianAddress,
      petDID
    );

    // 6. VC 서명 데이터 준비
    const petData = {
      petName: dto.petName,
      breed: dto.breed?.toString(),
      old: dto.old,
      weight: dto.weight,
      gender: dto.gender?.toString(),
      color: dto.color,
      feature: dto.feature,
      neutral: dto.neutral,
      specifics: dto.specifics,
    };

    const vcSigningData = this.vcService.prepareVCSigning({
      guardianAddress,
      petDID,
      biometricHash: featureVectorHash,
      petData,
    });

    return {
      success: true,
      petDID,
      message: 'Sign all three transactions and submit to POST /pet/register',
      petRegistrationTxData: {
        to: petTxData.to,
        data: petTxData.data,
        from: petTxData.from,
        gasLimit: petTxData.gasLimit,
        gasPrice: petTxData.gasPrice,
        value: petTxData.value,
      },
      guardianLinkTxData: {
        to: guardianLinkTxData.to,
        data: guardianLinkTxData.data,
        from: guardianLinkTxData.from,
        gasLimit: guardianLinkTxData.gasLimit,
        gasPrice: guardianLinkTxData.gasPrice,
        value: guardianLinkTxData.value,
      },
      vcSigningData: {
        message: vcSigningData.message,
        messageHash: vcSigningData.messageHash,
        signingData: vcSigningData.signingData,
        header: vcSigningData.header,
        encodedHeader: vcSigningData.encodedHeader,
        encodedPayload: vcSigningData.encodedPayload,
        instruction: vcSigningData.instruction,
      },
      nextStep: 'Sign petRegistrationTx, guardianLinkTx, and vcMessageHash, then call POST /pet/register with all signatures',
    };
  }

  /**
   * Step 3: PetDID 등록 - 서명 제출 및 백그라운드 처리
   *
   * 플로우:
   * 1. Nose image 재추출 → petDID 검증
   * 2. Pet 등록 signedTx → 블록체인 즉시 전송
   * 3. Guardian Link signedTx → 큐 등록
   * 4. VC signature → 큐 등록
   */
  @Post('register')
  @UseGuards(DIDAuthGuard)
  @ApiOperation({
    summary: 'Step 2: Submit Signatures and Register Pet on Blockchain',
  })
  @ApiResponse({
    status: 200,
    description: 'Pet registered successfully on blockchain, background jobs queued',
    schema: {
      example: {
        success: true,
        petDID: 'did:ethr:besu:0x1234567890abcdef1234567890abcdef12345678',
        txHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
        blockNumber: 12345,
        message: 'Pet registered successfully! Background jobs queued.',
        jobs: {
          guardianLink: 'job-abc123-def456',
          vc: 'job-def456-ghi789',
          imageMove: 'job-ghi789-jkl012'
        },
        note: 'Images will be moved to permanent storage, then Spring sync will be triggered automatically.'
      }
    }
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Invalid data, Pet DID mismatch, guardian not registered, or blockchain contract revert',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token',
  })
  @ApiResponse({
    status: 503,
    description: 'Service Unavailable - Retryable blockchain error (nonce conflict, timeout, etc.)',
    schema: {
      example: {
        success: false,
        error: 'Pet registration failed',
        errorCode: 'NONCE_TOO_LOW',
        retryable: true,
        txHash: null,
        blockNumber: null,
        details: { message: 'Nonce too low. Current nonce is 5, transaction nonce is 3.' }
      }
    }
  })
  async registerPet(
    @Req() req: Request,
    @Body() dto: CreatePetDto,
  ) {
    const guardianAddress = req.user?.address;

    // 1. 보호자 등록 여부 확인
    const guardianInfo = await this.vcProxyService.updateGuardianInfo({
      walletAddress: guardianAddress,
    }).catch(() => null);

    if (!guardianInfo) {
      return {
        success: false,
        error: '가디언이 등록되지 않았습니다. 먼저 등록해주세요!'
      };
    }

    // 2. 비문 이미지 확인
    if (!dto.noseImage) {
      throw new BadRequestException('비문 이미지가 필요합니다.');
    }

    // 3. S3 temp 폴더에서 비문 이미지 가져오기
    let noseImageBuffer: Buffer;
    try {
      noseImageBuffer = await this.commonService.getFileFromTemp(dto.noseImage);
    } catch (error) {
      console.error('S3에서 비문 이미지 가져오기 실패:', error);
      throw new BadRequestException('비문 이미지를 찾을 수 없습니다.');
    }

    // 4. 파일명에서 이미지 포맷 추출
    const fileExtension = dto.noseImage.split('.').pop()?.toLowerCase();
    const imageFormat = fileExtension === 'jpg' ? 'jpeg' : fileExtension;

    if (!['jpeg', 'png'].includes(imageFormat)) {
      throw new BadRequestException('Invalid file type. Only JPEG and PNG are allowed');
    }

    let featureVector: number[];
    let featureVectorHash: string;

    try {
      const mlResult = await this.noseEmbedderService.extractNoseVector(
        noseImageBuffer,
        imageFormat
      );

      if (!mlResult.success) {
        throw new BadRequestException(mlResult.errorMessage || 'Failed to extract nose vector');
      }

      featureVector = mlResult.vector;
      featureVectorHash = ethers.keccak256(
        ethers.toUtf8Bytes(JSON.stringify(featureVector))
      );
    } catch (error) {
      console.error('ML 서버 비문 추출 실패:', error);
      throw new BadRequestException('비문 추출에 실패했습니다. 이미지를 확인해주세요.');
    }

    // 3. PetDID 재계산 및 검증
    const didMethod = process.env.DIDMETHOD || 'ethr';
    const didNetwork = process.env.DIDNETWORK || 'besu';
    const petDID = `did:${didMethod}:${didNetwork}:${featureVectorHash}`;

    console.log(`✅ PetDID verified: ${petDID}`);

    // 4. Pet 등록 서명이 없으면 에러
    if (!dto.signedTx) {
      throw new BadRequestException('Pet registration signedTx is required. Call POST /pet/prepare-registration first.');
    }

    // 5. Pet 등록 (블록체인에 즉시 전송)
    const txResult = await this.petService.sendSignedTransaction(dto.signedTx);

    if (!txResult.success) {
      const errorResponse = {
        success: false,
        error: (txResult as any).errorMessage || 'Pet registration failed',
        errorCode: (txResult as any).errorCode,
        retryable: (txResult as any).retryable,
        txHash: (txResult as any).txHash,
        blockNumber: (txResult as any).blockNumber,
        details: (txResult as any).details
      };

      // Return with appropriate HTTP status code
      const httpStatus = (txResult as any).retryable ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_REQUEST;
      throw new HttpException(errorResponse, httpStatus);
    }

    console.log(`✅ Pet registered on blockchain: ${petDID} - TxHash: ${txResult.txHash}`);

    // 6. S3에 벡터 데이터 저장
    try {
      const s3Result = await this.commonService.savePetFeatureVector(featureVector, petDID);
      console.log(`✅ Feature vector saved to NCP Object Storage: ${s3Result.key}`);
    } catch (error) {
      console.error(`❌ Failed to upload feature vector to S3:`, error);
    }

    // 7. Pet 데이터 준비
    const petData = {
      petName: dto.petName,
      breed: dto.breed?.toString(),
      old: dto.old,
      weight: dto.weight,
      gender: dto.gender?.toString(),
      color: dto.color,
      feature: dto.feature,
      neutral: dto.neutral,
      specifics: dto.specifics,
      images: dto.images
    };

    // 8. 이미지 이동 큐 등록 (완료 후 자동으로 Spring 동기화 트리거)
    // Extract filenames from paths (e.g., "dogcatpaw-backend/temp/file.jpg" -> "file.jpg")
    const profileImageFileNames = dto.images && dto.images.trim()
      ? dto.images.split(',')
          .map(name => name.trim())
          .filter(name => name)
          .map(path => path.split('/').pop()) // Extract filename from path
      : [];

    const noseImageFileName = dto.noseImage.split('/').pop();

    const imageMoveJobId = await this.springService.queuePetImageMove(
      petDID,
      noseImageFileName,
      profileImageFileNames,
      guardianAddress,
      petData
    );
    console.log(`✅ Queued image move - Job ID: ${imageMoveJobId}`);

    // 9. Guardian Link 큐 등록
    let guardianLinkJobId = null;
    if (dto.guardianLinkSignedTx) {
      guardianLinkJobId = await this.blockchainService.queueGuardianLinkWithSignature(
        guardianAddress,
        petDID,
        dto.guardianLinkSignedTx
      );
      console.log(`✅ Queued Guardian Link - Job ID: ${guardianLinkJobId}`);
    } else {
      console.log(`⚠️ No Guardian Link signature - skipping Guardian Link`);
    }

    // 10. VC 생성 큐 등록
    let vcJobId = null;
    if (dto.vcSignature && dto.vcMessage) {
      // FormData로 전송된 vcMessage는 문자열이므로 파싱 필요
      let parsedVcMessage = dto.vcMessage;
      if (typeof dto.vcMessage === 'string') {
        try {
          parsedVcMessage = JSON.parse(dto.vcMessage);
        } catch (error) {
          console.error('❌ Failed to parse vcMessage:', error);
          throw new BadRequestException('Invalid vcMessage format');
        }
      }

      vcJobId = await this.vcQueueService.queuePetVCCreation(
        petDID,
        guardianAddress,
        featureVectorHash,
        petData,
        dto.vcSignature,
        parsedVcMessage
      );
      console.log(`✅ Queued VC creation - Job ID: ${vcJobId}`);
    } else {
      console.log(`⚠️ No VC signature - Pet registered without VC`);
    }

    return {
      success: true,
      petDID,
      txHash: txResult.txHash,
      blockNumber: txResult.blockNumber,
      message: 'Pet registered successfully! Background jobs queued.',
      jobs: {
        guardianLink: guardianLinkJobId || 'not_submitted',
        vc: vcJobId || 'not_submitted',
        imageMove: imageMoveJobId,
      },
      note: 'Images will be moved to permanent storage, then Spring sync will be triggered automatically.',
    };
  }

  /**
   * 소유권 이전 Step 1: 서명 준비 (현재 보호자가 호출)
   */
  @Post('prepare-transfer/:petDID')
  @UseGuards(DIDAuthGuard)
  @ApiOperation({
    summary: 'Step 1: Prepare Pet Ownership Transfer - Generate VC Signing Data',
  })
  @ApiResponse({
    status: 200,
    description: 'VC signing data prepared successfully',
    schema: {
      example: {
        success: true,
        message: {
          vc: {
            vcType: 'GuardianPetOwnershipTransferVC',
            credentialSubject: {
              previousGuardian: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0',
              guardian: '0x1234567890123456789012345678901234567890',
              petDID: 'did:ethr:besu:0xabcdef...',
              biometricHash: '0x...',
              petData: {
                petName: 'Max',
                breed: 'GOLDEN_RETRIEVER',
                old: 3
              }
            },
            issuedAt: '2025-10-25T12:00:00Z',
            nonce: 'abc123'
          }
        },
        messageHash: '0x1234567890abcdef...',
        nextStep: 'New guardian must sign and call POST /pet/accept-transfer/:petDID'
      }
    }
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Pet DID not found, caller not controller, or biometric data missing'
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token'
  })
  async prepareTransfer(
    @Param('petDID') petDID: string,
    @Req() req: Request,
    @Body() dto: { newGuardianAddress: string; petData: PetDataDto }
  ) {
    const currentGuardian = req.user?.address;

    // 1. Pet DID 존재 여부 확인
    const didDoc = await this.petService.getDIDDocument(petDID);
    if (!didDoc.exists) {
      return {
        success: false,
        error: '펫 DID가 존재하지 않습니다!',
      };
    }

    // 2. 현재 Controller 확인
    if (didDoc.controller.toLowerCase() !== currentGuardian.toLowerCase()) {
      return {
        success: false,
        error: 'Only current controller can initiate transfer',
      };
    }

    // 3. 비문 데이터 가져오기
    const biometricData = await this.petService.getBiometricData(petDID);

    // 5. 이전용 서명 데이터 생성
    // 💡 현재 소유자가 이 API를 호출하지만, 반환된 데이터는 "새 보호자"가 서명해야 함
    // 플로우: 현재 소유자 → 서명 데이터 생성 → 새 소유자에게 전달 → 새 소유자가 서명
    const transferSigningData = this.vcService.prepareTransferVCSigning({
      previousGuardian: currentGuardian,
      newGuardian: dto.newGuardianAddress,
      petDID,
      biometricHash: biometricData.featureVectorHash || '0x0',
      petData: dto.petData,
    });

    return {
      success: true,
      ...transferSigningData,
      nextStep: 'New guardian must sign and call POST /pet/accept-transfer/:petDID',
    };
  }

  /**
   * 소유권 이전 Step 2: 비문 검증 (새 보호자가 비문 사진 업로드)
   */
  @Post('verify-transfer/:petDID')
  @UseGuards(DIDAuthGuard)
  @ApiOperation({
    summary: 'Step 3: Verify New Guardian Biometric - Upload Nose Print for Matching',
  })
  @ApiResponse({
    status: 200,
    description: 'Biometric verification completed (check success field for result)',
    schema: {
      oneOf: [
        {
          description: 'Verification succeeded (≥50% similarity)',
          example: {
            success: true,
            similarity: 85,
            message: '비문 검증 성공! 이제 소유권 이전을 완료할 수 있습니다.',
            verificationProof: {
              petDID: 'did:ethr:besu:0xabcdef...',
              newGuardian: '0x1234567890123456789012345678901234567890',
              similarity: 85,
              verifiedAt: '2025-10-25T12:00:00.000Z',
              nonce: 'xyz789'
            },
            proofHash: '0x1234567890abcdef...',
            nextStep: 'Call POST /pet/accept-transfer/:petDID with signature and this proof'
          }
        },
        {
          description: 'Verification failed (<50% similarity)',
          example: {
            success: false,
            similarity: 35,
            message: '비문이 일치하지 않습니다. 소유권 이전을 진행할 수 없습니다.',
            error: '비문이 일치하지 않습니다. 소유권 이전을 진행할 수 없습니다.',
            threshold: 50
          }
        }
      ]
    }
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Pet DID not found, image not found in S3, or ML server failed'
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token'
  })
  async verifyTransfer(
    @Param('petDID') petDID: string,
    @Req() req: Request,
    @Body() imageDto: TranferImageUrlDto
  ): Promise<VerifyTransferResponseDto> {
    // 주소
    const newGuardian = req.user?.address;

    console.log(`🔍 [verify-transfer] Starting biometric verification for ${petDID}`);
    console.log(`🔍 [verify-transfer] Image filename: ${imageDto.image}`);
    console.log(`🔍 [verify-transfer] New guardian: ${newGuardian}`);

    // 1. 이미지 이동
    await this.commonService.saveNosePrintToPermanentStorage(imageDto.image, petDID)

    // 2. Pet의 기존 controller 가져오기
    const didDoc = await this.petService.getDIDDocument(petDID);
    if (!didDoc.exists) {
      return {
        success: false,
        similarity: 0,
        message: 'Pet DID not found',
        error: 'Pet DID not found',
      };
    }

    const imageKey = `nose-print-photo/${petDID}/${imageDto.image}`
    console.log(`🔍 [verify-transfer] Image key: ${imageKey}`);

    try {
      console.log(`🔍 [verify-transfer] Calling ML server compareWithStoredImage...`);
      const mlResult = await this.noseEmbedderService.compareWithStoredImage(
        imageKey,
        petDID,
      );

      console.log(`🔍 [verify-transfer] ML Result:`, JSON.stringify(mlResult, null, 2));

      if (!mlResult.success) {
        console.error(`❌ [verify-transfer] ML comparison failed: ${mlResult.errorMessage}`);
        throw new BadRequestException(mlResult.errorMessage || '추출 및 비교 실패');
      }

      // 6. 유사도 검증 (80% 이상)
      const threshold = 50;
      const similarityPercent = Math.round(mlResult.similarity * 100);

      if (similarityPercent < threshold) {
        return {
          success: false,
          similarity: similarityPercent,
          message: '비문이 일치하지 않습니다. 소유권 이전을 진행할 수 없습니다.',
          error: '비문이 일치하지 않습니다. 소유권 이전을 진행할 수 없습니다.',
          threshold: threshold,
        };
      }

      // 7. 블록체인에 검증 기록 - Queue for async processing (like email)
      const blockchainJobId = await this.blockchainService.queueBiometricVerification(
        petDID,
        90,
        2, // purpose: 2 = ownership_transfer
        newGuardian
      );
      console.log(`📝 Queued biometric verification for blockchain recording - Job ID: ${blockchainJobId}`);

      // 8. 검증 성공 - 증명 토큰 생성 (로컬에서 검증함)
      // TODO 나중에 컨트렉트 V3 업그레이드시 온체인로직으로 업그레이드 하는걸로
      const verificationProof = {
        petDID,
        newGuardian,
        similarity: similarityPercent,
        verifiedAt: new Date().toISOString(),
        nonce: Math.random().toString(36).substring(2),
      };

      const proofHash = ethers.keccak256(
        ethers.toUtf8Bytes(JSON.stringify(verificationProof))
      );

      return {
        success: true,
        similarity: similarityPercent,
        message: '비문 검증 성공! 이제 소유권 이전을 완료할 수 있습니다.',
        verificationProof,
        proofHash,
        nextStep: 'Call POST /pet/accept-transfer/:petDID with signature and this proof',
      };
    } catch (error) {
      console.error('❌ [verify-transfer] ML 서버 비문 검증 실패:', error);
      console.error('❌ [verify-transfer] Error details:', {
        message: error.message,
        stack: error.stack,
        response: error.response?.data
      });
      throw new BadRequestException('비문 검증에 실패했습니다.');
    }
  }

  /**
   * 소유권 이전 Step 3: 새 보호자 수락 (서명 + 비문 검증 증명과 함께)
   */
  @Post('accept-transfer/:petDID/:adoptionId')
  @UseGuards(DIDAuthGuard)
  @ApiOperation({
    summary: 'Step 4: Accept Pet Ownership Transfer - Execute Blockchain Transaction',
  })
  @ApiResponse({
    status: 200,
    description: 'Pet ownership transferred successfully on blockchain, VC processing queued',
    schema: {
      example: {
        success: true,
        txHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
        blockNumber: 12345,
        similarity: 85,
        vcTransferJobId: 'job-abc123-def456-ghi789',
        message: 'Pet ownership transferred successfully on blockchain. VC processing queued.'
      }
    }
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Invalid signature, expired verification proof, guardian mismatch, or blockchain contract revert',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or expired token',
  })
  @ApiResponse({
    status: 503,
    description: 'Service Unavailable - Retryable blockchain error (nonce conflict, timeout, etc.)',
    schema: {
      example: {
        success: false,
        error: 'Pet transfer failed',
        errorCode: 'NONCE_TOO_LOW',
        retryable: true,
        txHash: null,
        blockNumber: null,
        details: { message: 'Nonce too low. Current nonce is 5, transaction nonce is 3.' }
      }
    }
  })
  async acceptTransfer(
    @Param('petDID') petDID: string,
    @Param('adoptionId') adoptionId: number,
    @Req() req: Request,
    @Body() dto: AcceptTransferDto
  ) {
    console.log(dto.message.vc)
    const newGuardian = req.user?.address;

    // 1. 메시지의 새 보호자가 현재 사용자인지 확인
    const messageGuardian = dto.message.vc?.credentialSubject?.guardian;
    if (messageGuardian?.toLowerCase() !== newGuardian?.toLowerCase()) {
      return {
        success: false,
        error: 'Not the designated new guardian',
      };
    }

    // 2. 비문 검증 증명 확인
    if (!dto.verificationProof || dto.verificationProof.newGuardian?.toLowerCase() !== newGuardian?.toLowerCase()) {
      return {
        success: false,
        error: 'Valid biometric verification proof required',
      };
    }

    // 검증 시간 체크 (10분 이내)
    const verifiedAt = new Date(dto.verificationProof.verifiedAt);
    const now = new Date();
    const diffMinutes = (now.getTime() - verifiedAt.getTime()) / 1000 / 60;
    if (diffMinutes > 10) {
      return {
        success: false,
        error: 'Verification proof expired. Please verify biometric again.',
      };
    }

    // 3. Get previous guardian from message
    const previousGuardian = dto.message.vc?.credentialSubject?.previousGuardian;

    // 4. 온체인 Controller 변경 (Critical - must succeed)
    // ⚠️  중요: changeController는 현재 소유자만 실행 가능!
    // 프론트엔드에서 현재 소유자가 서명한 signedTx를 전달해야 함
    console.log(`🔍 [accept-transfer] Attempting changeController:`);
    console.log(`  - Pet DID: ${petDID}`);
    console.log(`  - Previous Guardian: ${previousGuardian}`);
    console.log(`  - New Guardian: ${newGuardian}`);
    console.log(`  - SignedTx provided: ${dto.signedTx ? 'Yes (length: ' + dto.signedTx.length + ')' : 'No'}`);

    // Get current controller from blockchain
    const didDoc = await this.petService.getDIDDocument(petDID);
    console.log(`  - Current Controller on-chain: ${didDoc.controller}`);
    console.log(`  - Expected Previous Guardian: ${previousGuardian}`);

    if (didDoc.controller.toLowerCase() !== previousGuardian.toLowerCase()) {
      console.error(`❌ Controller mismatch! On-chain: ${didDoc.controller}, Expected: ${previousGuardian}`);
    }

    const txResult = await this.petService.changeController(
      petDID,
      newGuardian,
      dto.signedTx
    );

    if (!txResult.success) {
      const errorResponse = {
        success: false,
        error: (txResult as any).errorMessage || 'Pet transfer failed',
        errorCode: (txResult as any).errorCode,
        retryable: (txResult as any).retryable,
        txHash: (txResult as any).txHash,
        blockNumber: (txResult as any).blockNumber,
        details: (txResult as any).details
      };

      // Return with appropriate HTTP status code
      const httpStatus = (txResult as any).retryable ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_REQUEST;
      throw new HttpException(errorResponse, httpStatus);
    }

    console.log(`✅ Pet transfered on blockchain: ${petDID} - TxHash: ${txResult.txHash}`);

    // 5. GuardianRegistry sync skipped
    // GuardianRegistry는 보조 매핑이고, linkPet/unlinkPet은 msg.sender가 guardian이어야 하므로
    // 백그라운드 job으로 처리 불가. PetDIDRegistry의 controller만 신뢰 가능한 소스.
    console.log(`⚠️  GuardianRegistry sync skipped (requires user signatures)`);

    // 6. Queue VC transfer processing (invalidate old VC + create new VC)
    // 블록체인 성공 후 즉시 응답, VC는 백그라운드에서 BullMQ로 처리
    const vcTransferJobId = await this.vcQueueService.queueVCTransfer(
      petDID,
      newGuardian,
      previousGuardian,
      dto.signature,
      dto.message,
      dto.vcSignedData,
      dto.petData
    );
    console.log(`📝 Queued VC transfer job - Job ID: ${vcTransferJobId}`);

    // 7. Spring 서버 동기화 큐 등록
    const springJobId = await this.springService.queueTransferPet(
      adoptionId,
      newGuardian
    );
    console.log(`✅ Queued Spring sync - Job ID: ${springJobId}`);

    return {
      success: true,
      txHash: txResult.txHash,
      blockNumber: txResult.blockNumber,
      similarity: dto.verificationProof.similarity,
      vcTransferJobId,
      message: 'Pet ownership transferred successfully on blockchain. VC processing queued.',
    };
  }




  /**
   * 펫 소유권 이전 히스토리 조회 (uses blockchain-indexer service)
   */
  @Get('history/:petDID')
  @ApiOperation({
    summary: 'Get Pet Ownership Transfer History - Adoption Records',
  })
  @ApiResponse({
    status: 200,
    description: 'Pet transfer history retrieved successfully (check source field for data source)',
    schema: {
      oneOf: [
        {
          description: 'Full history from indexer or blockchain',
          example: {
            success: true,
            petDID: 'did:ethr:besu:0xabcdef1234567890abcdef1234567890abcdef12',
            currentController: '0x1234567890123456789012345678901234567890',
            totalTransfers: 2,
            history: [
              {
                previousController: '0x0000000000000000000000000000000000000000',
                newController: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0',
                blockNumber: 10000,
                transactionHash: '0xabc123...',
                timestamp: 1698172800,
                timestampISO: '2024-10-25T12:00:00.000Z',
                transferIndex: 0
              },
              {
                previousController: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0',
                newController: '0x1234567890123456789012345678901234567890',
                blockNumber: 12345,
                transactionHash: '0xdef456...',
                timestamp: 1698259200,
                timestampISO: '2024-10-26T12:00:00.000Z',
                transferIndex: 1
              }
            ],
            source: 'blockchain-indexer'
          }
        },
        {
          description: 'Limited data when indexer offline and RPC range exceeded',
          example: {
            success: true,
            petDID: 'did:ethr:besu:0xabcdef1234567890abcdef1234567890abcdef12',
            currentController: '0x1234567890123456789012345678901234567890',
            totalTransfers: null,
            history: [],
            warning: 'Full history unavailable - indexer offline and RPC range limit exceeded',
            message: 'Only current controller is available.',
            createdDate: '2024-10-25T12:00:00.000Z',
            source: 'blockchain-fallback-limited'
          }
        }
      ]
    }
  })
  @ApiResponse({
    status: 200,
    description: 'Error retrieving pet history',
    schema: {
      example: {
        success: false,
        error: 'Failed to fetch pet history',
        message: 'Pet DID not found on blockchain'
      }
    }
  })
  async getPetControllerHistory(@Param('petDID') petDID: string) {
    try {
      // grpc를 통한 블록체인 히스토리 쿼리
      const indexerResponse = await this.indexerProxyService.getPetTransferHistory({
        petDID,
        limit: 100,
        offset: 0,
      });

      if (!indexerResponse.success) {
        // Fallback to blockchain if indexer fails
        console.warn(`Indexer service failed for ${petDID}, falling back to blockchain`);
        try {
          const history = await this.petService.getPetControllerHistory(petDID);
          return {
            success: true,
            ...history,
            source: 'blockchain-fallback',
          };
        } catch (blockchainError) {
          // If blockchain also fails due to RPC range limit
          if (blockchainError.message && blockchainError.message.includes('RPC range limit')) {
            const didDoc = await this.petService.getDIDDocument(petDID);
            return {
              success: true,
              petDID,
              currentController: didDoc.controller,
              totalTransfers: null,
              history: [],
              warning: 'Full history unavailable - indexer offline and RPC range limit exceeded',
              message: 'Only current controller is available.',
              createdDate: didDoc.created ? new Date(didDoc.created * 1000).toISOString() : null,
              source: 'blockchain-fallback-limited',
            };
          }
          throw blockchainError;
        }
      }

      // Return indexed data
      return {
        success: true,
        petDID: indexerResponse.petDID,
        totalTransfers: indexerResponse.totalTransfers,
        currentController: indexerResponse.history.length > 0
          ? indexerResponse.history[indexerResponse.history.length - 1].newController
          : null,
        history: indexerResponse.history.map(event => ({
          previousController: event.previousController,
          newController: event.newController,
          blockNumber: event.blockNumber,
          transactionHash: event.transactionHash,
          timestamp: event.timestamp,
          timestampISO: event.timestampISO,
          transferIndex: event.transferIndex,
        })),
        source: 'blockchain-indexer',
      };
    } catch (error) {
      return {
        success: false,
        error: 'Failed to fetch pet history',
        message: error.message,
      };
    }
  }


    // ==================== 🆕 Redis-based Adoption Transfer Flow ====================

    /**
     * POST /pet/transfer/init/:adoptionId
     *
     * Transfer 초기화 - 소유자가 입양 승인 및 이전 시작
     *
     * Flow:
     * 1. 소유자가 prepare-transfer 완료 후 호출
     * 2. Redis에 transfer 데이터 저장 (TTL: 24시간)
     * 3. Redis Pub/Sub로 채팅방에 알림 발행
     * 4. WebSocket으로 실시간 알림
     */
    @Post('transfer/init/:adoptionId')
    @UseGuards(DIDAuthGuard)
    @ApiOperation({
      summary: 'Initialize Pet Transfer - Store prepare-transfer data in Redis',
    })
    @ApiResponse({ status: 201, description: 'Transfer initialized successfully' })
    @ApiResponse({ status: 400, description: 'Invalid request data' })
    @ApiResponse({ status: 401, description: 'Unauthorized - not the owner' })
    async initTransfer(
      @Param('adoptionId') adoptionId: number,
      @Body() body: {
        petDID: string;
        roomId: number;
        prepareData: any;
        newGuardianAddress: string;
      },
      @Req() req: Request,
    ) {
      try {
        const currentUser = req.user as any;

        // Redis 키 생성
        const redisKey = `adoption:transfer:${adoptionId}`;

        // Transfer 데이터 구조
        const transferData = {
          petDID: body.petDID,
          adoptionId,
          roomId: body.roomId,
          status: 'INITIATED',
          prepareData: body.prepareData,
          currentGuardianAddress: currentUser.address.toLowerCase(),
          newGuardianAddress: body.newGuardianAddress.toLowerCase(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

        // Redis에 저장 (TTL: 24시간)
        await this.redisService.setex(
          redisKey,
          86400,  // 24 hours
          JSON.stringify(transferData),
        );

        console.log(`✅ Transfer initialized for adoption ${adoptionId}`);
        console.log(`  - Pet DID: ${body.petDID}`);
        console.log(`  - Room ID: ${body.roomId}`);
        console.log(`  - New Guardian: ${body.newGuardianAddress}`);

        // Redis Pub/Sub로 채팅방에 알림 발행
        const notificationMessage = {
          type: 'transferInitiated',
          adoptionId,
          petDID: body.petDID,
          status: 'INITIATED',
          message: '입양이 승인되었습니다! 비문 검증을 시작해주세요.',
          timestamp: new Date().toISOString(),
        };

        await this.redisService.publish(
          `nestjs:broadcast:${body.roomId}`,
          JSON.stringify(notificationMessage),
        );

        console.log(`📢 Published transferInitiated event to room ${body.roomId}`);

        // WebSocket으로도 직접 전송 (fallback)
        this.chatGateway.server
          .to(`room:${body.roomId}`)
          .emit('transferInitiated', notificationMessage);

        return {
          success: true,
          message: 'Transfer initiated successfully',
          adoptionId,
          expiresIn: 86400,
        };
      } catch (error) {
        console.error(`❌ Failed to initialize transfer:`, error);
        throw new BadRequestException({
          success: false,
          error: 'Failed to initialize transfer',
          message: error.message,
        });
      }
    }

    /**
     * GET /pet/transfer/data/:adoptionId
     *
     * Transfer 데이터 조회 - Redis에서 가져오기
     *
     * 입양자가 transfer 페이지에 진입할 때 Step 1 데이터를 가져옴
     */
    @Get('transfer/data/:adoptionId')
    @UseGuards(DIDAuthGuard)
    @ApiOperation({
      summary: 'Get Transfer Data from Redis',
    })
    @ApiResponse({ status: 200, description: 'Transfer data retrieved successfully' })
    @ApiResponse({ status: 404, description: 'Transfer not found or expired' })
    async getTransferData(
      @Param('adoptionId') adoptionId: number,
    ) {
      try {
        const redisKey = `adoption:transfer:${adoptionId}`;
        const data = await this.redisService.get(redisKey);

        if (!data) {
          throw new HttpException(
            {
              success: false,
              error: 'Transfer not found',
              message: '소유자가 아직 입양을 승인하지 않았거나, 이전 데이터가 만료되었습니다.',
            },
            HttpStatus.NOT_FOUND,
          );
        }

        const transferData = JSON.parse(data);

        console.log(`📥 Retrieved transfer data for adoption ${adoptionId}`);
        console.log(`  - Status: ${transferData.status}`);
        console.log(`  - Pet DID: ${transferData.petDID}`);

        return {
          success: true,
          data: transferData,
        };
      } catch (error) {
        if (error instanceof HttpException) {
          throw error;
        }

        console.error(`❌ Failed to get transfer data:`, error);
        throw new BadRequestException({
          success: false,
          error: 'Failed to retrieve transfer data',
          message: error.message,
        });
      }
    }

    /**
     * PATCH /pet/transfer/update/:adoptionId
     *
     * Transfer 상태 업데이트
     *
     * 입양자가 각 단계(서명, 검증)를 완료할 때마다 호출
     */
    @Patch('transfer/update/:adoptionId')
    @UseGuards(DIDAuthGuard)
    @ApiOperation({
      summary: 'Update Transfer Status in Redis',
    })
    @ApiResponse({ status: 200, description: 'Status updated successfully' })
    @ApiResponse({ status: 404, description: 'Transfer not found' })
    async updateTransferStatus(
      @Param('adoptionId') adoptionId: number,
      @Body() body: {
        status: 'SIGNED' | 'VERIFIED' | 'COMPLETED';
        signature?: string;
        verificationProof?: any;
        similarity?: number;
      },
    ) {
      try {
        const redisKey = `adoption:transfer:${adoptionId}`;
        const data = await this.redisService.get(redisKey);

        if (!data) {
          throw new HttpException(
            {
              success: false,
              error: 'Transfer not found',
              message: 'Transfer data not found or expired',
            },
            HttpStatus.NOT_FOUND,
          );
        }

        const transferData = JSON.parse(data);

        // 데이터 업데이트
        const updatedData = {
          ...transferData,
          status: body.status,
          signature: body.signature || transferData.signature,
          verificationProof: body.verificationProof || transferData.verificationProof,
          similarity: body.similarity !== undefined ? body.similarity : transferData.similarity,
          updatedAt: new Date().toISOString(),
        };

        // Redis 업데이트
        await this.redisService.setex(
          redisKey,
          86400,  // TTL 유지
          JSON.stringify(updatedData),
        );

        console.log(`✅ Transfer status updated for adoption ${adoptionId}`);
        console.log(`  - New Status: ${body.status}`);

        // Redis Pub/Sub로 알림 발행
        const notificationMessage = {
          type: 'transferUpdated',
          adoptionId,
          status: body.status,
          message: this.getStatusMessage(body.status),
          timestamp: new Date().toISOString(),
        };

        await this.redisService.publish(
          `nestjs:broadcast:${transferData.roomId}`,
          JSON.stringify(notificationMessage),
        );

        // WebSocket으로도 전송
        this.chatGateway.server
          .to(`room:${transferData.roomId}`)
          .emit('transferUpdated', notificationMessage);

        console.log(`📢 Published transferUpdated event to room ${transferData.roomId}`);

        return {
          success: true,
          message: 'Transfer status updated',
          status: body.status,
        };
      } catch (error) {
        if (error instanceof HttpException) {
          throw error;
        }

        console.error(`❌ Failed to update transfer status:`, error);
        throw new BadRequestException({
          success: false,
          error: 'Failed to update transfer status',
          message: error.message,
        });
      }
    }

// pet.controller.ts에 추가
  @Delete('transfer/cancel/:adoptionId')
  @UseGuards(DIDAuthGuard)
  async cancelTransfer(
    @Param('adoptionId') adoptionId: number,
    @Req() req: Request
  ) {
    const currentUser = req.user?.address;
    const redisKey = `pet-transfer:${adoptionId}`;

    try {
      // 1. Redis에서 데이터 먼저 조회
      const dataStr = await this.redisService.get(redisKey);

      if (!dataStr) {
        return {
          success: false,
          error: 'Transfer data not found',
        };
      }

      const transferData = JSON.parse(dataStr);

      // 2. 권한 체크 (소유자만 취소 가능)
      if (transferData.currentGuardianAddress?.toLowerCase() !== currentUser?.toLowerCase()) {
        return {
          success: false,
          error: 'Only the current owner can cancel the transfer',
        };
      }

      // 3. Redis 데이터 삭제
      await this.redisService.del(redisKey);
      console.log(`✅ Transfer cancelled for adoption ${adoptionId}`);

      // 4. WebSocket으로 알림 (roomId 사용)
      if (transferData.roomId) {
        await this.redisService.publish(
          `nestjs:broadcast:${transferData.roomId}`,
          JSON.stringify({
            type: 'transferCancelled',
            adoptionId,
            petDID: transferData.petDID,
            message: '입양 이전이 취소되었습니다.',
            timestamp: new Date().toISOString(),
          })
        );
        console.log(`📢 Published transferCancelled event to room ${transferData.roomId}`);
      }

      return {
        success: true,
        message: 'Transfer cancelled successfully',
      };
    } catch (error) {
      console.error('❌ Cancel transfer error:', error);
      return {
        success: false,
        error: 'Failed to cancel transfer',
      };
    }
  }

    /**
     * Helper: 상태별 메시지 반환
     */
    private getStatusMessage(status: string): string {
      const messages = {
        'INITIATED': '입양이 승인되었습니다.',
        'SIGNED': '서명이 완료되었습니다.',
        'VERIFIED': '비문 검증이 완료되었습니다.',
        'COMPLETED': '입양이 완료되었습니다!',
      };
      return messages[status] || '상태가 업데이트되었습니다.';
    }
}
