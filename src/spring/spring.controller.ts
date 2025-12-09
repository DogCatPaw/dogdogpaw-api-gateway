// api-gateway/src/spring/spring.controller.ts
import { Controller, Post, Get, Body, Param, UseGuards, Req, Query, ParseIntPipe, Delete, Patch, HttpException, HttpStatus, Catch, ExceptionFilter, ArgumentsHost } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery, ApiParam, ApiResponse } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { SpringService } from './spring.service';
import { SpringProxyService } from './spring.proxy.service';
import { VcProxyService } from '../vc/vc.proxy.service';
import { SpringAuthGuard } from '../auth/guard/spring-auth-guard';
import { SpringErrorCode } from 'src/common/const/spring-error-codes';

// Import DTOs
import { CreateAdoptionPostDto } from './dto/adoption.dto';
import { CreateDailyStoryDto, CreateReviewStoryDto } from './dto/story.dto';
import { WriteCommentDto } from './dto/comment.dto';
import { CreateChatRoomDto } from './dto/chat.dto';
import { CreateDonationPostDto, MakeDonationDto, PreparePaymentDto, ApprovePaymentDto } from './dto/donation.dto';
import { WalletAddress } from 'src/auth/decorator/wallet-address.decorator';

@ApiTags('Spring Backend Proxy')
@Controller('api')
export class SpringController {
  constructor(
    private readonly springProxyService: SpringProxyService,
  ) {}

  // ==================== Spring API Proxy Endpoints ====================

  // ========== Pet Profile API ==========

  @Get('pet')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Pet List',
  })
  @ApiResponse({ status: 200, description: 'Pet list retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async getMyPets(@WalletAddress() walletAddress: string) {
    return this.springProxyService.getMyPets(walletAddress);
  }

  // ========== Member API ==========

  @Get('member/profile')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Profile (My Page)',
  })
  @ApiResponse({
    status: 200,
    description: 'Profile retrieved successfully',
    schema: {
      properties: {
        isSuccess: { type: 'boolean', example: true },
        status: { type: 'string', example: '200 OK' },
        code: { type: 'string', example: 'COMMON201' },
        message: { type: 'string', example: '성공입니다' },
        result: {
          type: 'object',
          properties: {
            walletAddress: { type: 'string', example: '0x1234567890abcdef1234567890abcdef12345678' },
            profileImage: { type: 'string', example: 'https://example.com/profile.jpg' },
            username: { type: 'string', example: '홍길동' },
            nickname: { type: 'string', example: '댕냥집사' },
            phoneNumber: { type: 'string', example: '010-1234-5678' },
            createdAt: { type: 'string', format: 'date-time', example: '2025-01-15T10:30:00Z' }
          }
        }
      }
    }
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  @ApiResponse({ status: 404, description: 'Not Found - Member does not exist' })
  async getMemberProfile(@WalletAddress() walletAddress: string) {
    return this.springProxyService.getMemberProfile(walletAddress);
  }

  @Get('member/stories')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Stories (My Page)',
  })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination (last story ID from previous page)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of stories per page (default: 9, max: 50)' })
  @ApiQuery({
    name: 'type',
    required: false,
    type: String,
    description: 'Filter by story type',
    enum: ['DAILY', 'REVIEW', 'ADOPTION', 'DONATION']
  })
  @ApiResponse({ status: 200, description: 'User stories retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async getMemberStories(
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
    @Query('type') type?: string,
    @WalletAddress() walletAddress?: string
  ) {
    return this.springProxyService.getMemberStories({ cursor, size, type }, walletAddress);
  }

  // ========== Adoption Post API ==========

  @Get('adoption')
  @ApiOperation({
    summary: 'Get Adoption Posts (Cursor-based Pagination)',
  })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination (ID of last item from previous page)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of items per page (default: 10, max: 100)' })
  @ApiQuery({ name: 'status', required: false, type: String, description: 'Filter by adoption status: OPEN, PENDING, CLOSED', enum: ['OPEN', 'PENDING', 'CLOSED'] })
  @ApiQuery({ name: 'breed', required: false, type: String, description: 'Filter by pet breed (e.g., "Golden Retriever", "시바견")' })
  @ApiQuery({ name: 'region', required: false, type: String, description: 'Filter by region/province (e.g., "서울", "경기")' })
  @ApiQuery({ name: 'district', required: false, type: String, description: 'Filter by district/city (e.g., "강남구", "수원시")' })
  @ApiResponse({ status: 200, description: 'Adoption posts retrieved successfully' })
  async getAdoptions(
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
    @Query('status') status?: string,
    @Query('breed') breed?: string,
    @Query('region') region?: string,
    @Query('district') district?: string,
  ) {
    return this.springProxyService.getAdoptions({ cursor, size, status, breed, region, district });
  }

  @Get('adoption/detail/:adoptId')
  @ApiOperation({
    summary: 'Get Adoption Post Detail',
  })
  @ApiParam({ name: 'adoptId', required: true, type: Number, description: 'Adoption post ID to retrieve details for' })
  @ApiResponse({
    status: 200,
    description: 'Adoption post details retrieved successfully',
    schema: {
      example: {
        isSuccess: true,
        status: "200 OK",
        code: "COMMON200",
        message: "성공입니다",
        result: {
          title: "사랑스러운 골든 리트리버 입양하세요!",
          content: "건강하고 활발한 골든 리트리버입니다...",
          images: "https://kr.object.ncloudstorage.com/dogcatpaw-backend/adoption/photo1.jpg,photo2.jpg",
          did: "did:ethr:besu:0x1234567890abcdef",
          petProfile: "https://kr.object.ncloudstorage.com/dogcatpaw-backend/pet/profile.jpg",
          petName: "바둑이",
          old: 3,
          weight: 25.5,
          color: "골든",
          specifics: "활발하고 사람을 좋아함",
          gender: "MALE",
          breed: "GOLDEN_RETRIEVER",
          region: "SEOUL",
          district: "강남구",
          shelterName: "서울 유기견 보호소",
          deadline: "2025-12-31",
          status: "ACTIVE",
          neutral: true
        }
      }
    }
  })
  @ApiResponse({
    status: 404,
    description: 'Not Found - Adoption post does not exist',
    schema: {
      example: {
        isSuccess: false,
        status: "404 NOT_FOUND",
        code: "ADOPTION404",
        message: "해당되는 입양 공고가 없습니다.",
        result: null
      }
    }
  })
  async getAdoptionDetail(@Param('adoptId', ParseIntPipe) adoptId: number) {
    return this.springProxyService.getAdoptionDetail(adoptId);
  }

  @Get('adoption/home')
  @ApiOperation({
    summary: 'Get Home Screen Data',
  })
  @ApiResponse({ status: 200, description: 'Home screen data retrieved successfully' })
  async getAdoptionHome() {
    return this.springProxyService.getAdoptionHome();
  }

  @Post('adoption/post')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create Adoption Post',
  })
  @ApiResponse({ status: 201, description: 'Adoption post created successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid pet ID, missing required fields, or pet not owned by user' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async createAdoptionPost(@Body() dto: CreateAdoptionPostDto, @WalletAddress() walletAddress: string) {
    return this.springProxyService.createAdoptionPost(dto, walletAddress);
  }

  @Patch('adoption/:adoptionId')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Update Adoption Post',
  })
  @ApiParam({ name: 'adoptionId', type: Number, description: 'Adoption post ID to update' })
  @ApiResponse({ status: 200, description: 'Adoption post updated successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Cannot edit post (adoption in progress or completed)' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Only post creator can edit' })
  @ApiResponse({ status: 404, description: 'Not Found - Adoption post or pet does not exist' })
  async updateAdoptionPost(
    @Param('adoptionId', ParseIntPipe) adoptionId: number,
    @Body() dto: CreateAdoptionPostDto,
    @WalletAddress() walletAddress: string
  ) {
    return this.springProxyService.updateAdoptionPost(adoptionId, dto, walletAddress);
  }

  @Patch('adoption/:adoptionId/delegate')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Complete Adoption Process',
  })
  @ApiParam({ name: 'adoptionId', type: Number, description: 'Adoption post ID to mark as complete' })
  @ApiResponse({ status: 200, description: 'Adoption completed successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  @ApiResponse({ status: 403, description: 'Forbidden - Only the adoption post creator can complete the adoption' })
  @ApiResponse({ status: 404, description: 'Not Found - Adoption post does not exist' })
  async finalizeAdoption(@Param('adoptionId', ParseIntPipe) adoptionId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.finalizeAdoption(adoptionId, walletAddress);
  }

  // ========== Daily Story API ==========

  @Post('story/daily')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create Daily Story',
  })
  @ApiResponse({ status: 201, description: 'Daily story created successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid pet ID or missing required fields' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async createDailyStory(@Body() dto: CreateDailyStoryDto, @WalletAddress() walletAddress: string) {
    return this.springProxyService.createDailyStory(dto, walletAddress);
  }

  @Get('story/daily/stories')
  @ApiOperation({
    summary: 'Get All Daily Stories (Feed)',
  })
  @ApiQuery({ name: 'cursorId', required: false, type: Number, description: 'Cursor for pagination (last story ID from previous page)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of stories per page (default: 10, max: 50)' })
  @ApiResponse({ status: 200, description: 'Daily stories retrieved successfully' })
  async getDailyStories(
    @Query('cursorId') cursorId?: number,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getDailyStories({ cursorId, size });
  }


  @Get('story/daily/:stories')
  @ApiOperation({
    summary: 'Get Single Daily Story Detail',
  })
  @ApiParam({ name: 'stories', type: Number, description: 'Daily story ID to retrieve' })
  @ApiResponse({ status: 200, description: 'Daily story retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Not Found - Story does not exist' })
  async getDailyStory(@Param('stories', ParseIntPipe) storyId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.getDailyStory(storyId, walletAddress);
  }

  @Delete('story/daily/:storyId')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Delete Daily Story',
  })
  @ApiParam({ name: 'storyId', type: Number, description: 'Daily story ID to delete' })
  @ApiResponse({ status: 200, description: 'Story deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Only author can delete story' })
  @ApiResponse({ status: 404, description: 'Not Found - Story does not exist' })
  async deleteDailyStory(@Param('storyId', ParseIntPipe) storyId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.deleteDailyStory(storyId, walletAddress);
  }

  // ========== Adoption Review Story API ==========

  @Post('story/review')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create Adoption Review Story',
  })
  @ApiResponse({ status: 201, description: 'Adoption review created successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid pet ID or missing required fields' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async createReviewStory(@Body() dto: CreateReviewStoryDto, @WalletAddress() walletAddress: string) {
    console.log(dto)
    return this.springProxyService.createReviewStory(dto, walletAddress);
  }

  @Get('story/review/reviews')
  @ApiOperation({
    summary: 'Get All Adoption Review Stories',
  })
  @ApiQuery({ name: 'walletAddress', required: false, type: String, description: 'Wallet address for filtering user-specific reviews' })
  @ApiQuery({ name: 'keyword', required: false, type: String, description: 'Search keyword for filtering reviews' })
  @ApiQuery({ name: 'cursorId', required: false, type: Number, description: 'Cursor for pagination (last review ID)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of reviews per page (default: 9, max: 50)' })
  @ApiResponse({ status: 200, description: 'Adoption reviews retrieved successfully' })
  async getReviewStories(
    @Query('walletAddress') walletAddress?: string,
    @Query('keyword') keyword?: string,
    @Query('cursorId') cursorId?: number,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getReviewStories({ walletAddress, keyword, cursorId, size });
  }

  @Get('story/review/:reviews')
  @ApiOperation({
    summary: 'Get Single Adoption Review Detail',
  })
  @ApiParam({ name: 'reviews', type: Number, description: 'Adoption review ID to retrieve' })
  @ApiResponse({ status: 200, description: 'Adoption review retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Not Found - Review does not exist' })
  async getReviewStory(@Param('reviews', ParseIntPipe) reviewId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.getReviewStory(reviewId, walletAddress);
  }

  @Delete('story/review/:storyId')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Delete Adoption Review Story',
  })
  @ApiParam({ name: 'storyId', type: Number, description: 'Adoption review ID to delete' })
  @ApiResponse({ status: 200, description: 'Review deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Only author can delete review' })
  @ApiResponse({ status: 404, description: 'Not Found - Review does not exist' })
  async deleteReviewStory(@Param('storyId', ParseIntPipe) storyId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.deleteReviewStory(storyId, walletAddress);
  }

  // ========== Like and Comment API ==========

  @Post('like')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Toggle Like on Story',
  })
  @ApiQuery({ name: 'storyId', required: true, type: Number, description: 'Story ID to like/unlike (daily story or review story)' })
  @ApiResponse({ status: 200, description: 'Like toggled successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  @ApiResponse({ status: 404, description: 'Not Found - Story does not exist' })
  async toggleLike(
    @Query('storyId', ParseIntPipe) storyId: number,
    @WalletAddress() walletAddress: string
  ) {
    return this.springProxyService.toggleLike(storyId, walletAddress);
  }

  @Get('comment')
  @ApiOperation({
    summary: 'Get Comments for Story',
  })
  @ApiQuery({ name: 'storyId', required: true, type: Number, description: 'Story ID to get comments for' })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination (last comment ID)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of comments per page (default: 20, max: 100)' })
  @ApiResponse({ status: 200, description: 'Comments retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Not Found - Story does not exist' })
  async getComments(
    @Query('storyId', ParseIntPipe) storyId: number,
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getComments({ storyId, cursor, size });
  }

  @Post('comment')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Write Comment on Story',
  })
  @ApiResponse({ status: 201, description: 'Comment posted successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid story ID or empty comment' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  @ApiResponse({ status: 404, description: 'Not Found - Story does not exist' })
  async writeComment(@Body() dto: WriteCommentDto, @WalletAddress() walletAddress: string) {
    console.log(dto)
    return this.springProxyService.writeComment(dto, walletAddress);
  }

  @Delete('comment/:commentId')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Delete Comment',
  })
  @ApiParam({ name: 'commentId', type: Number, description: 'Comment ID to delete' })
  @ApiResponse({ status: 200, description: 'Comment deleted successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Only author can delete comment' })
  @ApiResponse({ status: 404, description: 'Not Found - Comment does not exist' })
  async deleteComment(@Param('commentId', ParseIntPipe) commentId: number, @WalletAddress() walletAddress: string) {
    return this.springProxyService.deleteComment(commentId, walletAddress);
  }

  // ========== Chat Room API ==========

  @Post('chat/room/create')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create Chat Room for Adoption',
  })
  @ApiResponse({ status: 201, description: 'Chat room created successfully', type: 'ChatRoomResponseDto' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid adoption post, wallet address format, or missing required fields' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  @ApiResponse({ status: 404, description: 'Not Found - Adoption post does not exist' })
  async createChatRoom(@Body() dto: CreateChatRoomDto, @WalletAddress() walletAddress: string) {
    return this.springProxyService.createChatRoom(dto, walletAddress);
  }

  @Get('chat/room/list')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Chat Rooms',
  })
  @ApiResponse({
    status: 200,
    description: 'Chat room list retrieved successfully (returns empty array if no rooms)',
    schema: {
      example: {
        isSuccess: true,
        status: "200 OK",
        code: "COMMON200",
        message: "성공입니다",
        result: []  // Empty array if no rooms
      }
    }
  })
  @ApiResponse({ status: 401, description: 'Unauthorized - Invalid or expired token' })
  async getChatRoomList(@WalletAddress() walletAddress: string) {
    try {
      return await this.springProxyService.getChatRoomList(walletAddress);
    } catch (error) {
      // 404 (채팅방 없음) → 빈 배열 반환
      if (error.status === 404 || error.response?.status === 404) {
        return {
          isSuccess: true,
          status: "200 OK",
          code: "COMMON200",
          message: "채팅방이 없습니다",
          result: []
        };
      }
      // 다른 에러는 그대로 throw
      throw error;
    }
  }

  @Get('chat/room/card')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get Chat Room Card Information',
  })
  @ApiQuery({
    name: 'roomId',
    required: true,
    type: Number,
    description: 'Chat room ID to get card information for',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Chat room card retrieved successfully (returns null if not found)',
    schema: {
      example: {
        isSuccess: true,
        status: "200 OK",
        code: "COMMON200",
        message: "성공입니다",
        result: null  // null if room not found
      }
    }
  })
  @ApiResponse({ status: 403, description: 'Forbidden - User is not a participant in this room' })
  async getChatRoomCard(
    @Query('roomId', ParseIntPipe) roomId: number,
    @Req() req: Request
  ) {
    const walletAddress = req.user?.address;
    try {
      return await this.springProxyService.getChatRoomCard(roomId, walletAddress);
    } catch (error) {
      // 404 (채팅방 없음) → null 반환
      if (error.status === 404 || error.response?.status === 404) {
        return {
          isSuccess: true,
          status: "200 OK",
          code: "COMMON200",
          message: "채팅방을 찾을 수 없습니다",
          result: null
        };
      }
      // 다른 에러는 그대로 throw (403 등)
      throw error;
    }
  }

  @Post('chat/:roomId/enter')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Enter Chat Room and Get Message History (REST API)',
  })
  @ApiParam({
    name: 'roomId',
    type: Number,
    description: 'Chat room ID to enter',
    example: 123,
  })
  @ApiResponse({
    status: 200,
    description: 'Entered room successfully, message history returned with all messages marked as read',
    schema: {
      example: {
        result: {
          roomId: 123,
          messages: [
            {
              messageId: 1,
              senderId: "0x9c34c486ae5fc0def0ec9cd138ddc55e96f0d5e0",
              senderName: "User B",
              message: "안녕하세요! 입양 문의드립니다.",
              isRead: true,
              createdAt: "2025-10-25T12:30:00.000Z"
            }
          ]
        }
      }
    }
  })
  @ApiResponse({ status: 403, description: 'Forbidden - User is not a participant in this room' })
  @ApiResponse({
    status: 200,
    description: 'Entered room successfully (returns empty messages if no messages yet)',
    schema: {
      example: {
        isSuccess: true,
        status: "200 OK",
        code: "COMMON200",
        message: "성공입니다",
        result: {
          roomId: 123,
          messages: []  // Empty array if no messages
        }
      }
    }
  })
  async enterChatRoom(
    @Param('roomId', ParseIntPipe) roomId: number,
    @WalletAddress() walletAddress: string
  ) {
    try {
      return await this.springProxyService.enterChatRoom(roomId, walletAddress);
    } catch (error) {
      // 404 (메시지 없음) → 빈 메시지 배열 반환
      if (error.status === 404 || error.response?.status === 404) {
        return {
          isSuccess: true,
          status: "200 OK",
          code: "COMMON200",
          message: "채팅방에 메시지가 없습니다",
          result: {
            roomId,
            messages: []
          }
        };
      }
      // 다른 에러는 그대로 throw (403 등)
      throw error;
    }
  }

  @Get('chat/room/:roomId/adoption')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get Adoption Post Info for Chat Room',
  })
  @ApiParam({
    name: 'roomId',
    type: Number,
    description: 'Chat room ID to get adoption info for',
    example: 1,
  })
  @ApiResponse({
    status: 200,
    description: 'Adoption info retrieved successfully (returns null if not found)',
    schema: {
      example: {
        isSuccess: true,
        status: "200 OK",
        code: "COMMON200",
        message: "성공입니다",
        result: null  // null if not found
      }
    }
  })
  @ApiResponse({ status: 403, description: 'Forbidden - User is not a participant in this room' })
  async getChatAdoptionInfo(
    @Param('roomId', ParseIntPipe) roomId: number,
    @Req() req: Request
  ) {
    const walletAddress = req.user?.address;
    try {
      return await this.springProxyService.getChatAdoptionInfo(roomId, walletAddress);
    } catch (error) {
      // 404 (입양 정보 없음) → null 반환
      if (error.status === 404 || error.response?.status === 404) {
        return {
          isSuccess: true,
          status: "200 OK",
          code: "COMMON200",
          message: "입양 정보를 찾을 수 없습니다",
          result: null
        };
      }
      // 다른 에러는 그대로 throw (403 등)
      throw error;
    }
  }

  // ========== Donation Management API ==========

  @Post('donation/posts')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Create Donation Post',
  })
  @ApiResponse({ status: 201, description: 'Donation post created successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid data or missing required fields' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  async createDonationPost(@Body() dto: CreateDonationPostDto, @WalletAddress() walletAddress: string) {
    return this.springProxyService.createDonationPost(dto, walletAddress);
  }

  @Get('donation/list')
  @ApiOperation({
    summary: 'Get All Donation Posts',
  })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Items per page (default: 10, max: 100)' })
  @ApiQuery({ name: 'breed', required: false, type: String, description: 'Filter by pet breed' })
  @ApiQuery({ name: 'status', required: false, type: String, description: 'Filter by status', enum: ['ACTIVE', 'ACHIEVED', 'CLOSED'] })
  @ApiResponse({ status: 200, description: 'Donation list retrieved successfully' })
  async getDonationList(
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
    @Query('breed') breed?: string,
    @Query('status') status?: string,
  ) {
    return this.springProxyService.getDonationList({ cursor, size, breed, status });
  }


  @Get('donation/:donationId')
  @ApiOperation({
    summary: 'Get Donation Detail and History',
  })
  @ApiParam({ name: 'donationId', required: true, type: Number, description: 'Donation campaign ID' })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for donation history pagination' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of donation records per page' })
  @ApiResponse({ status: 200, description: 'Donation details retrieved successfully' })
  @ApiResponse({ status: 404, description: 'Not Found - Donation campaign does not exist' })
  async getDonation(
    @Param('donationId', ParseIntPipe) donationId: number,
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getDonation(donationId, { cursor, size });
  }

  @Post('donations')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Make Donation',
  })
  @ApiResponse({ status: 201, description: 'Donation made successfully' })
  @ApiResponse({ status: 400, description: 'Bad Request - Insufficient bones or invalid donation ID' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  @ApiResponse({ status: 404, description: 'Not Found - Donation campaign does not exist' })
  async makeDonation(@Body() dto: MakeDonationDto, @WalletAddress() walletAddress: string) {
    console.log(dto)
    return this.springProxyService.makeDonation(dto, walletAddress);
  }

  @Get('donations/mine')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Donation History',
  })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Donations per page (default: 20, max: 100)' })
  @ApiResponse({ status: 200, description: 'Donation history retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  async getMyDonationHistory(
    @WalletAddress() walletAddress: string,
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getMyDonationHistory({ cursor, size }, walletAddress);
  }

  @Get('donations/bone/')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Get My Bone Balance',
  })
  @ApiResponse({ status: 200, description: 'Bone balance retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  async getMyBoneBalance(@WalletAddress() walletAddress: string) {
    return this.springProxyService.getMyBoneBalance(walletAddress);
  }

  // ========== Payment API ==========

  @Post('payment/prepare')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Prepare Payment for Bone Purchase',
  })
  @ApiResponse({ status: 200, description: 'Payment preparation successful, order created' })
  @ApiResponse({ status: 400, description: 'Bad Request - Invalid item ID' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  async preparePayment(@Body() dto: PreparePaymentDto, @WalletAddress() walletAddress: string) {
    console.log(dto)
    return this.springProxyService.preparePayment(dto, walletAddress);
  }

  @Post('payment/approve')
  @UseGuards(SpringAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Approve Payment and Add Bones',
  })
  @ApiResponse({ status: 200, description: 'Payment approved successfully, bones added to account' })
  @ApiResponse({ status: 400, description: 'Bad Request - Payment verification failed, amount mismatch, or invalid payment key' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  @ApiResponse({ status: 404, description: 'Not Found - Order does not exist' })
  async approvePayment(@Body() dto: ApprovePaymentDto, @WalletAddress() walletAddress: string) {
    console.log('[approvePayment] Request data:', JSON.stringify(dto, null, 2));
    console.log('[approvePayment] Wallet address:', walletAddress);
    return this.springProxyService.approvePayment(dto, walletAddress);
  }

  // ========== Admin API ==========

  @Get('admin')
  @ApiBearerAuth('access-token')
  @UseGuards(SpringAuthGuard)
  @ApiOperation({
    summary: 'Get All Members and Pets (Admin Only)',
  })
  @ApiQuery({ name: 'cursor', required: false, type: String, description: 'Cursor for pagination (ISO date-time string of last member from previous page)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of members per page (default: 10, max: 100)' })
  @ApiResponse({ status: 200, description: 'Member list retrieved successfully' })
  @ApiResponse({ status: 401, description: 'Unauthorized - Login required' })
  @ApiResponse({ status: 403, description: 'Forbidden - Admin role required' })
  async getAdminMembers(
    @WalletAddress() walletAddress: string,
    @Query('cursor') cursor?: string,
    @Query('size') size?: number,
  ) {
    return this.springProxyService.getAdminMembers(cursor, size, walletAddress);
  }

  // ========== Shelter API ==========

  @Get('shelter')
  @ApiOperation({
    summary: 'Get Shelter List',
  })
  @ApiQuery({ name: 'cursor', required: false, type: Number, description: 'Cursor for pagination (last shelter ID)' })
  @ApiQuery({ name: 'size', required: false, type: Number, description: 'Number of shelters per page (default: 8, max: 100)' })
  @ApiQuery({
    name: 'region',
    required: false,
    enum: ['SEOUL', 'BUSAN', 'DAEGU', 'INCHEON', 'GWANGJU', 'DAEJEON', 'ULSAN', 'SEJONG', 'GYEONGGI', 'GANGWON', 'CHUNGBUK', 'CHUNGNAM', 'JEONBUK', 'JEONNAM', 'GYEONGBUK', 'GYEONGNAM', 'JEJU'],
    description: 'Filter by region (province/metropolitan city)',
  })
  @ApiQuery({ name: 'district', required: false, type: String, description: 'Filter by district/city' })
  @ApiQuery({ name: 'keyword', required: false, type: String, description: 'Search by shelter name' })
  @ApiResponse({ status: 200, description: 'Shelter list retrieved successfully' })
  async getShelters(
    @Query('cursor') cursor?: number,
    @Query('size') size?: number,
    @Query('region') region?: string,
    @Query('district') district?: string,
    @Query('keyword') keyword?: string,
  ) {
    return this.springProxyService.getShelters({ cursor, size, region, district, keyword });
  }





  
}
