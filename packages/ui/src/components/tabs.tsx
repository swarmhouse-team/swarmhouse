'use client';

import {
  createContext,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useId,
} from 'react';

import { cn } from '../lib/cn';

type TabsOrientation = 'horizontal' | 'vertical';

/** `line` задаётся на `TabsList`, а `TabsTrigger` подхватывает его из контекста. */
export type TabsListVariant = 'default' | 'line';

type TabsContextValue = {
  id: string;
  orientation: TabsOrientation;
  value: string;
  onValueChange: (value: string) => void;
};

const TabsContext = createContext<TabsContextValue | null>(null);
const TabsListVariantContext = createContext<TabsListVariant>('default');

function useTabsContext() {
  const context = useContext(TabsContext);

  if (!context) {
    throw new Error('Tabs components must be used inside <Tabs>');
  }

  return context;
}

type TabsProps = Omit<ComponentProps<'div'>, 'onChange'> & {
  value: string;
  onValueChange: (value: string) => void;
  orientation?: TabsOrientation;
};

export function Tabs({
  value,
  onValueChange,
  orientation = 'horizontal',
  className,
  children,
  ...props
}: TabsProps) {
  const id = useId();

  return (
    <TabsContext.Provider value={{ id, orientation, value, onValueChange }}>
      <div
        data-slot="tabs"
        data-orientation={orientation}
        className={cn('flex gap-2', className)}
        {...props}
      >
        {children}
      </div>
    </TabsContext.Provider>
  );
}

const tabsListClasses: Record<TabsListVariant, string> = {
  default: 'inline-flex w-fit items-center rounded-lg bg-muted p-1 text-muted-foreground',
  line: 'inline-flex w-full items-center rounded-none border-b border-border bg-transparent p-0 text-muted-foreground',
};

type TabsListProps = ComponentProps<'div'> & {
  variant?: TabsListVariant;
};

export function TabsList({ className, variant = 'default', onKeyDown, ...props }: TabsListProps) {
  const { orientation } = useTabsContext();

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);

    if (event.defaultPrevented) {
      return;
    }

    const previousKey = orientation === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
    const nextKey = orientation === 'horizontal' ? 'ArrowRight' : 'ArrowDown';

    if (![previousKey, nextKey, 'Home', 'End'].includes(event.key)) {
      return;
    }

    const tabs = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
    );
    const currentIndex = tabs.indexOf(document.activeElement as HTMLButtonElement);

    if (currentIndex === -1 || tabs.length === 0) {
      return;
    }

    event.preventDefault();

    const targetIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? tabs.length - 1
          : (currentIndex + (event.key === nextKey ? 1 : -1) + tabs.length) % tabs.length;

    tabs[targetIndex]?.focus();
    tabs[targetIndex]?.click();
  };

  return (
    <TabsListVariantContext.Provider value={variant}>
      <div
        role="tablist"
        aria-orientation={orientation}
        data-slot="tabs-list"
        data-variant={variant}
        data-orientation={orientation}
        className={cn(tabsListClasses[variant], className)}
        onKeyDown={handleKeyDown}
        {...props}
      />
    </TabsListVariantContext.Provider>
  );
}

const tabsTriggerBaseClasses =
  'inline-flex items-center justify-center whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50';

const tabsTriggerClasses: Record<TabsListVariant, string> = {
  default:
    'h-8 rounded-md px-3 text-sm font-medium data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm',
  line: 'h-11 flex-1 rounded-none px-0 text-sm font-normal text-foreground shadow-none data-[state=active]:bg-transparent data-[state=active]:font-medium data-[state=active]:shadow-[inset_0_-2px_0_var(--foreground)]',
};

type TabsTriggerProps = ComponentProps<'button'> & {
  value: string;
};

export function TabsTrigger({ value, className, onClick, ...props }: TabsTriggerProps) {
  const context = useTabsContext();
  const variant = useContext(TabsListVariantContext);
  const isActive = context.value === value;

  return (
    <button
      type="button"
      role="tab"
      id={`${context.id}-trigger-${value}`}
      aria-controls={`${context.id}-content-${value}`}
      aria-selected={isActive}
      tabIndex={isActive ? 0 : -1}
      data-slot="tabs-trigger"
      data-state={isActive ? 'active' : 'inactive'}
      className={cn(tabsTriggerBaseClasses, tabsTriggerClasses[variant], className)}
      onClick={(event) => {
        onClick?.(event);

        if (!event.defaultPrevented) {
          context.onValueChange(value);
        }
      }}
      {...props}
    />
  );
}

type TabsContentProps = ComponentProps<'div'> & {
  value: string;
  children: ReactNode;
};

export function TabsContent({ value, className, ...props }: TabsContentProps) {
  const context = useTabsContext();

  if (context.value !== value) {
    return null;
  }

  return (
    <div
      role="tabpanel"
      id={`${context.id}-content-${value}`}
      aria-labelledby={`${context.id}-trigger-${value}`}
      data-slot="tabs-content"
      data-state="active"
      className={cn('outline-none', className)}
      {...props}
    />
  );
}
