# Задачи

## 1. Контракты

- [x] 1.1 В `packages/shared/src/contracts/warehouse.ts` добавить `role` (`owner` | `observer`) в `inviteWarehouseMemberSchema`
- [x] 1.2 Добавить схемы запросов и ответов для списка участников, приглашений, смены роли и удаления
- [x] 1.3 Добавить публичные коды ошибок участников и приглашений в `WAREHOUSE_HTTP_ERROR_CODES`
- [x] 1.4 Обновить `warehouse.spec.ts` в shared и пересобрать пакет

## 2. База данных

- [x] 2.1 Добавить модель `WarehouseInvitation` в `apps/api/prisma/models/warehouse-invitation.prisma`
- [x] 2.2 Создать миграцию с таблицей `warehouse_invitations`, FK на `warehouses` с `ON DELETE CASCADE` и уникальным индексом `(warehouse_id, email)`
- [x] 2.3 Проверить миграцию на тестовой базе и сгенерировать Prisma-клиент

## 3. Порты и репозитории

- [x] 3.1 Расширить `WarehouseMemberRepository`: список активных участников, смена роли, удаление, подсчёт владельцев
- [x] 3.2 Добавить порт `WarehouseInvitationRepository`: вставка, поиск по email, список, поиск по id, удаление
- [x] 3.3 Реализовать оба порта в `infrastructure/prisma/repositories`

## 4. Use cases

- [x] 4.1 `ListWarehouseMembers`: активные участники и ожидающие приглашения, доступно любому участнику
- [x] 4.2 `InviteWarehouseMember`: только владелец, нормализация email, проверки дублей участника и приглашения
- [x] 4.3 `RevokeWarehouseInvitation`: только владелец
- [x] 4.4 `ChangeWarehouseMemberRole`: только владелец, запрет на смену своей роли, правило последнего владельца
- [x] 4.5 `RemoveWarehouseMember`: только владелец, запрет на удаление себя, правило последнего владельца
- [x] 4.6 Unit-спеки на каждый use case по образцу `delete-warehouse.use-case.spec.ts`

## 5. HTTP

- [x] 5.1 Добавить `warehouse-members.controller.ts` с маршрутами из design
- [x] 5.2 Добавить DTO в `warehouse-http.dto.ts` на основе схем shared
- [x] 5.3 Добавить новые ошибки приложения и обновить `warehouse-error-mapping.spec.ts`
- [x] 5.4 Зарегистрировать use cases и контроллер в `warehouse.module.ts`
- [x] 5.5 Интеграционные HTTP-тесты в `test/integration/warehouse` для всех маршрутов и кодов ошибок

## 6. Проверка

- [x] 6.1 Запустить `openspec validate warehouse-invitations-backend --strict`
- [x] 6.2 Запустить lint, typecheck, unit и интеграционные тесты API и shared
- [x] 6.3 Убедиться, что фронтенд не сломан изменением `inviteWarehouseMemberSchema`

## 7. Вне этой задачи

- Переход фронтенда на новые эндпоинты выполняется отдельным change после слияния API.
