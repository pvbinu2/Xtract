import { Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../auth/auth.decorators';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @Roles('admin')
  check() {
    return this.healthService.checkAll();
  }

  @Post('storage-containers')
  @Roles('admin')
  createStorageContainers() {
    return this.healthService.createStorageContainers();
  }
}
