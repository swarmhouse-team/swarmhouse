'use client';

import { currentUserQueryKey, getCurrentUser } from '@/entities/session';
import {
  toWarehouseMembers,
  useChangeWarehouseMemberRole,
  useInviteWarehouseMember,
  useRemoveWarehouseMember,
  useRevokeWarehouseInvitation,
  useWarehouseMembers,
  type WarehouseMember,
  type WarehouseMemberRole,
} from '@/entities/warehouse';
import { HttpError, useErrorMessage } from '@/shared/api';
import { useZodResolver } from '@/shared/i18n';
import {
  inviteWarehouseMemberSchema,
  WAREHOUSE_HTTP_ERROR_CODES,
  type InviteWarehouseMember,
} from '@robots/shared';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
  Heading,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Text,
  toast,
} from '@robots/ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { WarehouseMemberRow, type RoleLabels } from './warehouse-member-row';

type WarehouseUsersTabProps = {
  warehouseId: string;
  onDone: () => void;
};

const EMPTY_MEMBERS: readonly WarehouseMember[] = [];

/** Эти коды относятся к самому email: показываем ошибку у поля формы, а не тост. */
const EMAIL_FIELD_ERROR_KEYS: Readonly<Record<string, 'alreadyInvited' | 'userNotRegistered'>> = {
  [WAREHOUSE_HTTP_ERROR_CODES.MEMBER_ALREADY_EXISTS]: 'alreadyInvited',
  [WAREHOUSE_HTTP_ERROR_CODES.INVITATION_ALREADY_EXISTS]: 'alreadyInvited',
  [WAREHOUSE_HTTP_ERROR_CODES.USER_NOT_REGISTERED]: 'userNotRegistered',
};

export function WarehouseUsersTab({ warehouseId, onDone }: WarehouseUsersTabProps) {
  const t = useTranslations('warehouses.settings.users');
  const getErrorMessage = useErrorMessage();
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

  const { data: currentUser } = useQuery({
    queryKey: currentUserQueryKey,
    queryFn: ({ signal }) => getCurrentUser(signal),
  });
  const membersQuery = useWarehouseMembers(warehouseId);
  const { mutate: inviteMember, isPending: isInviting } = useInviteWarehouseMember(warehouseId);
  const { mutate: revokeInvitation, isPending: isRevoking } =
    useRevokeWarehouseInvitation(warehouseId);
  const { mutate: changeMemberRole } = useChangeWarehouseMemberRole(warehouseId);
  const { mutate: removeMember, isPending: isRemoving } = useRemoveWarehouseMember(warehouseId);
  const [memberToRemove, setMemberToRemove] = useState<WarehouseMember | null>(null);

  const currentUserId = currentUser?.id;
  const members = useMemo(
    () =>
      membersQuery.data ? toWarehouseMembers(membersQuery.data, currentUserId) : EMPTY_MEMBERS,
    [membersQuery.data, currentUserId],
  );

  const roleLabels: RoleLabels = {
    owner: t('ownerRole'),
    observer: t('observerRole'),
  };

  const activeCount = members.filter((member) => member.status === 'active').length;
  const pendingCount = members.filter((member) => member.status === 'pending').length;

  const handleInvite = form.handleSubmit(({ email, role }) => {
    const normalizedEmail = email.trim().toLowerCase();

    if (members.some((member) => member.email.toLowerCase() === normalizedEmail)) {
      form.setError('email', { message: t('alreadyInvited') });
      return;
    }

    inviteMember(
      { email: normalizedEmail, role },
      {
        onSuccess: () => form.reset({ email: '', role: inviteRole }),
        onError: (error) => {
          const fieldKey =
            error instanceof HttpError ? EMAIL_FIELD_ERROR_KEYS[error.code] : undefined;
          if (fieldKey) {
            form.setError('email', { message: t(fieldKey) });
            return;
          }

          toast.error(getErrorMessage(error));
        },
      },
    );
  });

  const handleInviteRoleChange = useCallback(
    (role: string) => {
      setInviteRole(role as WarehouseMemberRole);
      form.setValue('role', role as WarehouseMemberRole);
    },
    [form],
  );

  const handleRoleChange = useCallback(
    (member: WarehouseMember, role: WarehouseMemberRole) => {
      changeMemberRole({ userId: member.id, body: { role } });
    },
    [changeMemberRole],
  );

  const handleRemove = useCallback((member: WarehouseMember) => setMemberToRemove(member), []);

  const handleConfirmRemove = useCallback(() => {
    if (!memberToRemove) {
      return;
    }

    const onSettled = () => setMemberToRemove(null);
    if (memberToRemove.status === 'pending') {
      revokeInvitation(memberToRemove.id, { onSettled });
      return;
    }

    removeMember(memberToRemove.id, { onSettled });
  }, [memberToRemove, removeMember, revokeInvitation]);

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

                <Button type="submit" disabled={!emailValue.trim() || isInviting}>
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

            {membersQuery.isSuccess ? (
              <Text as="span" variant="muted" size="xs">
                {t('participantsCount', { active: activeCount, pending: pendingCount })}
              </Text>
            ) : null}
          </div>

          {membersQuery.isPending ? (
            <Text role="status" variant="muted" size="sm">
              {t('loading')}
            </Text>
          ) : membersQuery.isError ? (
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <Text role="alert" size="sm">
                {t('loadError')}
              </Text>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={membersQuery.isFetching}
                onClick={() => void membersQuery.refetch()}
              >
                {t('retry')}
              </Button>
            </div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {members.map((member) => (
                <WarehouseMemberRow
                  key={member.id}
                  member={member}
                  roleLabels={roleLabels}
                  onRoleChange={handleRoleChange}
                  isBusy={isRemoving || isRevoking}
                  onRemove={handleRemove}
                />
              ))}
            </ul>
          )}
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

      <Dialog
        open={memberToRemove !== null}
        onOpenChange={(open) => !open && setMemberToRemove(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {memberToRemove?.status === 'pending' ? t('revokeTitle') : t('removeTitle')}
            </DialogTitle>
            <DialogDescription>
              {memberToRemove?.status === 'pending'
                ? t('revokeDescription', { email: memberToRemove.email })
                : t('removeDescription', { name: memberToRemove?.name ?? '' })}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMemberToRemove(null)}
              disabled={isRemoving || isRevoking}
            >
              {t('cancel')}
            </Button>

            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmRemove}
              disabled={isRemoving || isRevoking}
            >
              {memberToRemove?.status === 'pending' ? t('revokeConfirm') : t('removeConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
