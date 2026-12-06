import { CqrsModule, QueryBus } from '@nestjs/cqrs';
import { GetStationsForTaskQuery } from './public/station-messages';
import { WarehouseAccess } from './application/warehouse-access';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { CacheModule } from '../../cache/cache.module';
import { CachePort } from '../../cache/application/ports/cache.port';
import { validateEnv } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { DeleteWarehouse } from './application/commands/delete-warehouse/delete-warehouse.use-case';
import { EditWarehouseMap } from './application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import { UpdateWarehouse } from './application/commands/update-warehouse/update-warehouse.use-case';
import { GetWarehouseMap } from './application/queries/get-warehouse-map/get-warehouse-map.use-case';
import { GetWarehouse } from './application/queries/get-warehouse/get-warehouse.use-case';
import { WarehouseModule } from './warehouse.module';

describe('WarehouseModule', () => {
  it('gives every warehouse consumer the single CachePort from CacheModule', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () =>
            validateEnv({
              NODE_ENV: 'test',
              DATABASE_URL: 'postgresql://localhost:5432/robots',
              JWT_ACCESS_SECRET: 'test-secret',
              CACHE_DRIVER: 'memory',
              CACHE_MEMORY_MAX_ENTRIES: '8',
            }),
        }),
        CqrsModule.forRoot(),
        WarehouseModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $transaction: () => Promise.reject(new Error('The wiring test does not use the database')),
      })
      .compile();

    const warehouse = moduleRef.select(WarehouseModule);
    const fromCacheModule = moduleRef.select(CacheModule).get(CachePort);
    const fromWarehouseModule = warehouse.get(CachePort);
    const consumers = [
      warehouse.get(UpdateWarehouse),
      warehouse.get(DeleteWarehouse),
      warehouse.get(GetWarehouse),
    ];

    expect(fromWarehouseModule).toBe(fromCacheModule);
    expect(consumers.map((consumer) => injectedCache(consumer))).toEqual([
      fromCacheModule,
      fromCacheModule,
      fromCacheModule,
    ]);
    expect(warehouse.get(GetWarehouseMap)).toBeInstanceOf(GetWarehouseMap);
    expect(warehouse.get(EditWarehouseMap)).toBeInstanceOf(EditWarehouseMap);
    expect(injectedCache(warehouse.get(GetWarehouseMap))).toBeUndefined();
    await moduleRef.init();
    const denied = new Error('Access denied');
    vi.spyOn(warehouse.get(WarehouseAccess), 'requireOwner').mockRejectedValueOnce(denied);
    await expect(
      moduleRef.get(QueryBus).execute(new GetStationsForTaskQuery('warehouse', 'observer', [])),
    ).rejects.toBe(denied);
    await moduleRef.close();
  });
});

function injectedCache(instance: object): CachePort | undefined {
  if (!('cache' in instance)) {
    return undefined;
  }
  const cache: unknown = instance.cache;
  if (!(cache instanceof CachePort)) {
    throw new Error('consumer cache is not CachePort');
  }
  return cache;
}
