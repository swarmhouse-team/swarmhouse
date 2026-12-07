import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/shared/lib/test-utils';

import { WarehouseSettingsDialog } from './warehouse-settings-dialog';

it('saves only when the trimmed warehouse name changes', async () => {
  const warehouse = {
    warehouseId: '11111111-1111-4111-8111-111111111111',
    name: 'Основной склад',
    createdAt: null,
    updatedAt: null,
    role: 'owner' as const,
  };
  const onSave = vi.fn(async () => undefined);
  renderWithProviders(
    <WarehouseSettingsDialog warehouse={warehouse} open onOpenChange={vi.fn()} onSave={onSave} />,
  );
  const name = screen.getByRole('textbox', { name: 'Название' });
  const save = screen.getByRole('button', { name: 'Сохранить' });
  expect(save).toBeDisabled();

  fireEvent.change(name, { target: { value: 'Новый склад' } });
  await waitFor(() => expect(save).toBeEnabled());

  fireEvent.change(name, { target: { value: `  ${warehouse.name}  ` } });
  expect(save).toBeDisabled();
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(name, { target: { value: '  Новый склад  ' } });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  await waitFor(() =>
    expect(onSave).toHaveBeenCalledExactlyOnceWith(warehouse.warehouseId, 'Новый склад'),
  );
});
