# Склад: HTTP и realtime

Один процесс API, один сервер Socket.IO. Глобальный префикс HTTP — `/api`. Engine path — `/api/socket.io`. Namespace — `/warehouse`. Path, namespace, лимит 20 подписок и кадр 16 КиБ заданы в `packages/shared`. Комната `warehouse:{lowercaseWarehouseId}` собирается только на сервере, клиент её не шлёт. Redis-адаптера сокетов нет: второй инстанс подписчиков не видит.

Передайте access JWT в `handshake.auth.token`. При ошибке токена клиент получает `connect_error`. Подписка доступна участникам склада, редактирование карты — только владельцу. Origin сокета задаётся `WAREHOUSE_SOCKET_ORIGINS` (точный список через запятую, `*` не wildcard). Запрос без Origin отклоняется. Если переменная не задана, production не разрешает никого; development разрешает `http://localhost:3000` и `http://localhost:3001`. Origin не заменяет права на склад.

## HTTP

| Метод    | Путь                               | Что делает                                            |
| -------- | ---------------------------------- | ----------------------------------------------------- |
| `GET`    | `/api/warehouses`                  | Список складов текущего участника, без карты.         |
| `POST`   | `/api/warehouses`                  | Создаёт склад и пустую карту.                         |
| `GET`    | `/api/warehouses/:warehouseId`     | Метаданные одного склада, без карты. Кэш 30 с.        |
| `PATCH`  | `/api/warehouses/:warehouseId`     | Переименование.                                       |
| `DELETE` | `/api/warehouses/:warehouseId`     | Удаление, тело ответа пустое.                         |
| `GET`    | `/api/warehouses/:warehouseId/map` | Снимок карты. В кэш не кладётся.                      |
| `POST`   | `/api/maps/:mapId/operations`      | Одна операция. Тело: `expectedVersion` и `operation`. |

Правка карты по HTTP и по сокету вызывает один и тот же use case. Успех HTTP — полная карта в теле. Конфликт версии — `409`: клиент снова читает карту. No-op — `changed: false`, события подписчикам нет.

## Сокет

По истечении access JWT сервер отключает сокет. В обработчике события `disconnect` с причиной `io server disconnect` получите свежий access-токен, запишите его в `socket.auth.token` и явно вызовите `socket.connect()`. После события `connect` снова отправьте `warehouse.subscribe` с нужным `warehouseId`. Дождитесь ответа `{ ok: true }`, затем прочитайте карту через `GET /api/warehouses/:warehouseId/map`.

Комната только серверная: `warehouse:{lowercaseWarehouseId}`. Клиент её имя не присылает. На одно соединение не больше 20 подписок. Кадр больше 16 КиБ — отказ, без выполнения команды.

Клиент шлёт и ждёт ack:

- `warehouse.subscribe` / `warehouse.unsubscribe` — `{ warehouseId }`. Успех: `{ ok: true }`. Склад не найден или ошибка: `{ ok: false, error }`.
- `warehouse.map.edit` — `{ mapId, expectedVersion, operation }`. Успех: `{ ok: true, data }` с тем же смыслом, что ответ HTTP-правки, включая полную карту в `data`.

Сервер публикует в комнату после commit, at-most-once. Падение между commit и emit теряет событие. Outbox нет. Ошибка отправки commit не отменяет.

- `warehouse.map.changed` — `warehouseId`, `mapId`, сохранённая `version`, одна `operation`, `createdId` у `placeRobot` и `placeStation`. Снимка карты нет. No-op и конфликт версии это событие не шлют.
- `warehouse.updated` — `{ warehouseId }` после переименования.
- `warehouse.deleted` — `{ warehouseId }`. После него сокеты выводятся из комнаты.

## Клиент карты

1. Подписать обработчики.
2. `warehouse.subscribe` и дождаться `{ ok: true }`.
3. `GET /api/warehouses/:warehouseId/map`.
4. Пока идёт GET, запоминать максимальную `version` уведомлений этого `mapId`.
5. После GET сравнить `snapshot.version` с максимальной уже виденной version. Если snapshot старше — запланировать ещё один проход.
6. `version` не выше уже применённой игнорировать. Соседняя version (`локальная + 1`) применяется локально вместе с `operation`. Скачок version уходит в GET.
7. Параллельные GET одного склада не запускать. Пока запрос идёт, новые сигналы только поднимают флаг «нужен ещё проход».
8. Между повторными GET — пауза не короче 500 мс. Это пауза клиента, не таймер socket.
9. Ответ своей команды не доказывает, что чужие изменения уже видны.
10. После reconnect — новая подписка и новое чтение.
11. Периодическая сверка карты — 15 с. Она не связана с TTL метаданных.

`warehouse.updated` не гарантирует, что следующий `GET /api/warehouses/:warehouseId` свежий: удаление кэша может не пройти, а конкурентное чтение может записать прежний payload. Верхней границы наблюдаемой задержки нет. TTL 30 с ограничивает жизнь записи метаданных склада и не обещает свежесть у клиента. Карта этим TTL не кэшируется.

Изменяющую команду клиент сам не ретраит ни по HTTP, ни по сокету. Timeout или обрыв после отправки — неизвестный результат: заново подписаться и прочитать карту по HTTP. `expectedVersion` не заменяет дедупликацию.
