import { Controller, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger";
import { CommonService } from "./common.service";
import { DIDAuthGuard } from "../auth/guard/did-auth-guard";
import { PresignedUrlResponseDto } from "./dto/presigned-url.dto";

@Controller('api/common')
@UseGuards(DIDAuthGuard)
@ApiBearerAuth('access-token')
@ApiTags('Common')
export class CommonController {
    constructor(
        private readonly commonService: CommonService,
    ) {}

    @Post()
    @ApiOperation({
        summary: 'Generate S3 Presigned URL for Image Upload',
    })
    @ApiResponse({
        status: 200,
        description: 'Presigned URL generated successfully',
        type: PresignedUrlResponseDto,
    })
    @ApiResponse({
        status: 401,
        description: 'Unauthorized - Invalid or expired token',
    })
    async createPresignedUrl(){
        return {
            url: await this.commonService.createPresignedUrl(),
        }
    }
}