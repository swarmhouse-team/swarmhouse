'use client';

import { type WarehouseMember, type WarehouseMemberRole } from '@/entities/warehouse';
import { useZodResolver } from '@/shared/i18n';
import { inviteWarehouseMemberSchema, type InviteWarehouseMember } from '@robots/shared';
import {
  Avatar,
  Button,
  DialogBody,
  DialogFooter,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
  Heading,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
} from '@robots/ui';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

type WarehouseUsersTabProps = {
  members: readonly WarehouseMember[];
  onMembersChange: (members: readonly WarehouseMember[]) => void;
  onDone: () => void;
};

type RoleLabels = Record<WarehouseMemberRole, string>;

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
  onRoleChange: (memberId: string, role: WarehouseMemberRole) => void;
  onRemove: (memberId: string) => void;
};

function WarehouseMemberRow({
  member,
  roleLabels,
  onRoleChange,
  onRemove,
}: WarehouseMemberRowProps) {
  const t = useTranslations('warehouses.settings.users');
  const isPending = member.status === 'pending';

  const handleRoleChange = useCallback(
    (role: string) => onRoleChange(member.id, role as WarehouseMemberRole),
    [member.id, onRoleChange],
  );

  const handleRemove = useCallback(() => onRemove(member.id), [member.id, onRemove]);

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
            disabled={isPending}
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

export function WarehouseUsersTab({ members, onMembersChange, onDone }: WarehouseUsersTabProps) {
  const t = useTranslations('warehouses.settings.users');
  const [inviteRole, setInviteRole] = useState<WarehouseMemberRole>('observer');
  const form = useForm<InviteWarehouseMember>({
    resolver: useZodResolver(inviteWarehouseMemberSchema),
    defaultValues: {
      email: '',
      role: 'observer',
    },
  });

  const emailValue = useWatch({
    control: form.control,
    name: 'email',
  });

  const roleLabels: RoleLabels = {
    owner: t('ownerRole'),
    observer: t('observerRole'),
  };

  const activeCount = members.filter((member) => member.status === 'active').length;

  const pendingCount = members.filter((member) => member.status === 'pending').length;

  const handleInvite = form.handleSubmit(({ email, role }) => {
    const normalizedEmail = email.trim().toLowerCase();

    const alreadyExists = members.some((member) => member.email.toLowerCase() === normalizedEmail);

    if (alreadyExists) {
      form.setError('email', {
        message: t('alreadyInvited'),
      });

      return;
    }

    const newMember: WarehouseMember = {
      id: crypto.randomUUID(),
      name: normalizedEmail,
      email: normalizedEmail,
      role,
      status: 'pending',
      isCurrentUser: false,
    };

    onMembersChange([...members, newMember]);
    form.reset({ email: '', role: inviteRole });
  });

  const handleInviteRoleChange = useCallback(
    (role: string) => {
      setInviteRole(role as WarehouseMemberRole);
      form.setValue('role', role as WarehouseMemberRole);
    },
    [form],
  );

  const handleRoleChange = useCallback(
    (memberId: string, role: WarehouseMemberRole) => {
      onMembersChange(
        members.map((member) => (member.id === memberId ? { ...member, role } : member)),
      );
    },
    [members, onMembersChange],
  );

  const handleRemove = useCallback(
    (memberId: string) => {
      onMembersChange(members.filter((member) => member.id !== memberId));
    },
    [members, onMembersChange],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DialogBody className="flex-1 space-y-6">
        <div>
          <Heading level={3} size="xs" className="mb-3">
            {t('inviteLabel')}
          </Heading>

          <Form {...form}>
            <form
              onSubmit={handleInvite}
              className="flex flex-col gap-3 sm:flex-row sm:items-start"
            >
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormControl>
                      <Input
                        {...field}
                        type="email"
                        placeholder={t('emailPlaceholder')}
                        autoComplete="email"
                      />
                    </FormControl>

                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex gap-2">
                <Select value={inviteRole} onValueChange={handleInviteRoleChange}>
                  <SelectTrigger aria-label={t('inviteRoleLabel')} className="min-w-32">
                    <SelectValue />
                  </SelectTrigger>

                  <SelectContent>
                    <SelectItem value="owner">{roleLabels.owner}</SelectItem>
                    <SelectItem value="observer">{roleLabels.observer}</SelectItem>
                  </SelectContent>
                </Select>

                <Button type="submit" disabled={!emailValue.trim()}>
                  {t('invite')}
                </Button>
              </div>
            </form>
          </Form>

          <Text variant="muted" size="xs" className="mt-2">
            {t('roleDescription')}
          </Text>
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between gap-4">
            <Heading level={3} size="xs">
              {t('participants')}
            </Heading>

            <Text as="span" variant="muted" size="xs">
              {t('participantsCount', { active: activeCount, pending: pendingCount })}
            </Text>
          </div>

          <ul className="divide-y rounded-lg border">
            {members.map((member) => (
              <WarehouseMemberRow
                key={member.id}
                member={member}
                roleLabels={roleLabels}
                onRoleChange={handleRoleChange}
                onRemove={handleRemove}
              />
            ))}
          </ul>
        </div>
      </DialogBody>

      <DialogFooter className="items-center justify-between gap-3">
        <Text variant="muted" size="xs">
          {t('roleChangeHint')}
        </Text>

        <Button type="button" onClick={onDone}>
          {t('done')}
        </Button>
      </DialogFooter>
    </div>
  );
}
