'use client';

import { type WarehouseMember, type WarehouseMemberRole } from '@/entities/warehouse';
import {
  Avatar,
  Button,
  Icon,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

export type RoleLabels = Record<WarehouseMemberRole, string>;

function getInitials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

type WarehouseMemberRowProps = {
  member: WarehouseMember;
  roleLabels: RoleLabels;
  onRoleChange: (member: WarehouseMember, role: WarehouseMemberRole) => void;
  isBusy: boolean;
  onRemove: (member: WarehouseMember) => void;
};

export function WarehouseMemberRow({
  member,
  roleLabels,
  onRoleChange,
  isBusy,
  onRemove,
}: WarehouseMemberRowProps) {
  const t = useTranslations('warehouses.settings.users');
  const isPending = member.status === 'pending';

  const handleRoleChange = useCallback(
    (role: string) => onRoleChange(member, role as WarehouseMemberRole),
    [member, onRoleChange],
  );

  const handleRemove = useCallback(() => onRemove(member), [member, onRemove]);

  return (
    <li className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar variant={isPending ? 'dashed' : 'default'}>
          {isPending ? '@' : getInitials(member.name)}
        </Avatar>

        <div className="min-w-0">
          <Text size="sm" weight="medium" className="truncate">
            {isPending ? member.email : member.name}
            {member.isCurrentUser ? ` ${t('currentUser')}` : ''}
          </Text>

          <Text variant="muted" size="xs" className="truncate">
            {isPending ? t('invitationSentAs', { role: roleLabels[member.role] }) : member.email}
          </Text>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:justify-end">
        {member.isCurrentUser ? (
          <Text as="span" size="sm" variant="muted">
            {roleLabels[member.role]}
          </Text>
        ) : (
          <Select
            size="sm"
            value={member.role}
            disabled={isPending || isBusy}
            onValueChange={handleRoleChange}
          >
            <SelectTrigger aria-label={t('roleLabel', { name: member.name })} className="min-w-28">
              <SelectValue />
            </SelectTrigger>

            <SelectContent>
              <SelectItem value="owner">{roleLabels.owner}</SelectItem>
              <SelectItem value="observer">{roleLabels.observer}</SelectItem>
            </SelectContent>
          </Select>
        )}

        {isPending ? (
          <Text
            as="span"
            size="xs"
            className="rounded-full bg-warning/15 px-2 py-1 text-warning-foreground"
          >
            {t('pending')}
          </Text>
        ) : null}

        {!member.isCurrentUser ? (
          <>
            <span aria-hidden="true" className="h-5 w-px bg-border" />

            <Button
              type="button"
              variant="ghost-destructive"
              size="icon-sm"
              aria-label={t('removeLabel', { name: isPending ? member.email : member.name })}
              disabled={isBusy}
              onClick={handleRemove}
            >
              <Icon name="x" />
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}
