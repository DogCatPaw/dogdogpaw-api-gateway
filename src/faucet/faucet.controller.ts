// api-gateway/src/faucet/faucet.controller.ts
import { Controller, Post, Get, Body, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth, ApiBody } from '@nestjs/swagger';
import { FaucetProxyService } from './faucet.proxy.service';
import { RequestFundsDto } from './dto/request-funds.dto';
import { GetBalanceDto } from './dto/get-balance.dto';
import { GetHistoryDto } from './dto/get-history.dto';
import { DIDAuthGuard } from 'src/auth/guard/did-auth-guard';

@Controller('api/faucet')
@ApiTags('Faucet')
export class FaucetController {
  constructor(private faucetProxyService: FaucetProxyService) {}

  /**
   * Request test ETH from faucet
   */
  @Post('request')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Request Test ETH from Faucet',
  })
  @ApiBody({ type: RequestFundsDto })
  @ApiResponse({
    status: 200,
    description: 'Request processed successfully - check success field in response',
    schema: {
      oneOf: [
        {
          description: 'Success - Funds sent',
          example: {
            success: true,
            data: {
              transactionHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
              walletAddress: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0',
              amount: '100',
              timestamp: '2024-01-15T10:30:00.000Z'
            },
            message: 'Funds sent successfully',
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        },
        {
          description: 'Error - Cooldown active',
          example: {
            success: false,
            data: null,
            errorCode: 'COOLDOWN_ACTIVE',
            errorMessage: 'Please wait 45 minutes before requesting again',
            retryable: true,
            timestamp: '2024-01-15T10:30:00.000Z',
            message: 'Cooldown period active'
          }
        },
        {
          description: 'Error - Invalid address',
          example: {
            success: false,
            data: null,
            errorCode: 'INVALID_ADDRESS',
            errorMessage: 'Invalid wallet address format',
            retryable: false,
            timestamp: '2024-01-15T10:30:00.000Z',
            message: 'Invalid wallet address'
          }
        },
        {
          description: 'Error - Amount too high',
          example: {
            success: false,
            data: null,
            errorCode: 'AMOUNT_TOO_HIGH',
            errorMessage: 'Amount exceeds maximum of 1000 ETH',
            retryable: false,
            timestamp: '2024-01-15T10:30:00.000Z',
            message: 'Amount too high'
          }
        }
      ]
    }
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or missing access token'
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Invalid request body or validation failed'
  })
  async requestFunds(@Body() body: RequestFundsDto) {
    const { walletAddress, amount } = body;
    return this.faucetProxyService.requestFunds(walletAddress, amount);
  }

  /**
   * Get balance of faucet or specific address
   */
  @Get('balance')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get Balance of Faucet or Specific Wallet',
  })
  @ApiResponse({
    status: 200,
    description: 'Balance retrieved successfully',
    schema: {
      oneOf: [
        {
          description: 'Success',
          example: {
            success: true,
            data: {
              balance: '1234.5678',
              address: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0'
            },
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        },
        {
          description: 'Error - Balance check failed',
          example: {
            success: false,
            data: null,
            errorCode: 'BALANCE_CHECK_FAILED',
            errorMessage: 'Failed to retrieve balance from blockchain',
            retryable: true,
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        }
      ]
    }
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or missing access token'
  })
  async getFaucetBalance(@Query() query: GetBalanceDto) {
    return this.faucetProxyService.getFaucetBalance(query.address);
  }

  /**
   * Get faucet transaction history
   */
  @Get('history')
  @UseGuards(DIDAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get Faucet Transaction History',
  })
  @ApiResponse({
    status: 200,
    description: 'Transaction history retrieved successfully',
    schema: {
      oneOf: [
        {
          description: 'Success',
          example: {
            success: true,
            data: {
              transactions: [
                {
                  transactionHash: '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
                  toAddress: '0xe9ebc691ccfb15cb4bf31af83c624b7020f0d2c0',
                  amount: '100',
                  timestamp: '2024-01-15T10:30:00.000Z',
                  status: 'success'
                },
                {
                  transactionHash: '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
                  toAddress: '0x1234567890123456789012345678901234567890',
                  amount: '50',
                  timestamp: '2024-01-15T10:25:00.000Z',
                  status: 'success'
                }
              ]
            },
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        },
        {
          description: 'Error - History fetch failed',
          example: {
            success: false,
            data: null,
            errorCode: 'HISTORY_FETCH_FAILED',
            errorMessage: 'Failed to retrieve transaction history',
            retryable: true,
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        }
      ]
    }
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - Invalid or missing access token'
  })
  @ApiResponse({
    status: 400,
    description: 'Bad Request - Invalid query parameters'
  })
  async getFaucetHistory(@Query() query: GetHistoryDto) {
    return this.faucetProxyService.getFaucetHistory(query.address, query.limit);
  }

  /**
   * Health Check - Faucet 서비스 gRPC 연결 상태 확인
   */
  @Get('health')
  @ApiOperation({
    summary: 'Check Faucet Service Health'
  })
  @ApiResponse({
    status: 200,
    description: 'Health check completed - check status field for actual health',
    schema: {
      oneOf: [
        {
          description: 'Service Healthy',
          example: {
            status: 'success',
            grpcStatus: 1,
            message: 'Faucet service is healthy. Block: 12345, Balance: 1000.5 ETH',
            timestamp: '2024-01-15T10:30:00.000Z',
            version: '1.0.0'
          }
        },
        {
          description: 'Service Unhealthy',
          example: {
            status: 'error',
            grpcStatus: 'NOT_SERVING',
            message: 'Failed to connect to Faucet gRPC service',
            timestamp: '2024-01-15T10:30:00.000Z'
          }
        }
      ]
    }
  })
  async healthCheck() {
    try {
      const result = await this.faucetProxyService.healthCheck('FaucetService');
      return {
        status: 'success',
        grpcStatus: result.status,
        message: result.message,
        timestamp: result.timestamp,
        version: result.version,
      };
    } catch (error) {
      return {
        status: 'error',
        grpcStatus: 'NOT_SERVING',
        message: error.message || 'Failed to connect to Faucet gRPC service',
        timestamp: new Date().toISOString(),
      };
    }
  }
}
