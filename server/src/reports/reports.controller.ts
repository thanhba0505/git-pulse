import { Controller, Get, Delete, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Request } from 'express';
import { PaginationQueryDto } from './dto/pagination-query.dto';
import { ReportsService } from './reports.service';
import { JwtAuthGuard, AuthenticatedUser } from '../auth/guards/jwt-auth.guard';

@ApiTags('Report History')
@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get()
  @ApiOperation({ summary: 'List generated standup report histories' })
  async listReports(@Req() req: Request & { user: AuthenticatedUser }) {
    return this.reportsService.listReports(req.user.id);
  }

  @Get('summaries')
  @ApiOperation({ summary: 'List paginated AI summary history records' })
  async listSummariesPaginated(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query() query: PaginationQueryDto,
  ) {
    return this.reportsService.listSummariesPaginated(req.user.id, query.page, query.pageSize);
  }

  @Get('submissions')
  @ApiOperation({ summary: 'List paginated report submission records (Parabol & Auto Standup)' })
  async listSubmissionsPaginated(
    @Req() req: Request & { user: AuthenticatedUser },
    @Query() query: PaginationQueryDto,
  ) {
    return this.reportsService.listSubmissionsPaginated(req.user.id, query.page, query.pageSize);
  }

  @Delete('submissions/:id')
  @ApiOperation({ summary: 'Delete a report submission record from history' })
  async deleteSubmission(
    @Req() req: Request & { user: AuthenticatedUser },
    @Param('id') id: string,
  ) {
    return this.reportsService.deleteSubmission(req.user.id, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single report details' })
  async getReport(@Req() req: Request & { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.reportsService.getReportById(req.user.id, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a report from history' })
  async deleteReport(@Req() req: Request & { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.reportsService.deleteReport(req.user.id, id);
  }
}
