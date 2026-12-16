import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import {
  Button,
  buttonClasses,
  buttonSizes,
  type ButtonSize,
  type ButtonVariant,
} from 'open-design-ui/button';
import { safeRechargeUrl } from '@shared/link-billing';
import { isBillingDashboard, type OpenTvHookId, type OutboundConversionTarget } from '@shared/tracking-config';
import { getTranslations } from '../../i18n';
import { planCheckout } from '../../store/checkout-refresh';
import { showPricing, useAppStore } from '../../store/useAppStore';
import { resolveTemplatePlacementId } from '../../utils/monetization';
import {
  buildAttributedOutboundUrl,
  createTrackingEntryId,
  getTrackingRuntimeStatus,
  subscribeTrackingStatus,
  trackOutboundClick,
} from '../../tracking/tracert';

export interface AttributedOutboundLinkProps {
  readonly billingUrl?: string;
  readonly onOpenExternal?: (url: string) => void;
  readonly targetKind: OutboundConversionTarget;
  readonly hookId: OpenTvHookId;
  readonly area: string;
  readonly element: string;
  readonly medium?: string;
  readonly campaign?: string;
  readonly placementId?: string;
  readonly recommendedPlan?: string;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly testId?: string;
  readonly icon?: ReactNode;
  readonly children: ReactNode;
}

export function AttributedOutboundLink({
  targetKind: requestedTarget,
  billingUrl,
  onOpenExternal,
  hookId,
  area,
  element,
  medium,
  campaign,
  placementId,
  recommendedPlan,
  variant = 'secondary',
  size = 'sm',
  className,
  style,
  testId,
  icon,
  children,
}: AttributedOutboundLinkProps) {
  const locale = useAppStore((s) => s.locale);
  const guest = useAppStore(s => s.standalone && s.accountStatus?.signedIn === false && !s.accountStatus.reauthRequired && !s.sessionExpired);
  const dashboard = (requestedTarget === 'billing_plan' || requestedTarget === 'billing_recharge') &&
    (!billingUrl || isBillingDashboard(new URL(safeRechargeUrl(billingUrl))));
  const targetKind = guest && dashboard ? 'pricing' : requestedTarget;
  const billingAccount = useAppStore(s =>
    s.accountStatus?.signedIn && !s.sessionExpired && !s.accountStatus.workspaceConfirmationRequired
      ? s.accountStatus : undefined,
  );
  const billingWorkspaceId = billingAccount?.activeWorkspace?.workspaceId;
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const projects = useAppStore((s) => s.projects);
  const markCheckoutOutbound = useAppStore((s) => s.markCheckoutOutbound);
  const effectivePlacementId = useMemo(() => {
    if (placementId) return placementId;
    const activeProject = activeProjectId
      ? projects.find((project) => project.id === activeProjectId)
      : undefined;
    return resolveTemplatePlacementId(activeProject);
  }, [placementId, activeProjectId, projects]);
  const trackingStatus = useSyncExternalStore(
    subscribeTrackingStatus,
    getTrackingRuntimeStatus,
    getTrackingRuntimeStatus,
  );
  const [entryId, setEntryId] = useState<string>(() => createTrackingEntryId());
  const rotateTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
      }
    };
  }, []);

  const renderedLink = useMemo(
    () =>
      buildAttributedOutboundUrl({
        target: targetKind,
        billingUrl,
        billingWorkspaceId,
        hookId,
        entryId,
        locale,
        medium,
        campaign,
        placementId: effectivePlacementId,
        recommendedPlan,
      }),
    // trackingStatus.active ensures href flips reactively when telemetry consent or DNT changes.
    [
      targetKind,
      billingUrl,
      billingWorkspaceId,
      hookId,
      entryId,
      locale,
      medium,
      campaign,
      effectivePlacementId,
      recommendedPlan,
      trackingStatus.active,
    ],
  );

  const handleActivate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (targetKind !== 'go') markCheckoutOutbound(targetKind === 'billing_plan' ? planCheckout : undefined);
    const freshLink = buildAttributedOutboundUrl({
      target: targetKind,
      billingUrl,
      billingWorkspaceId,
      hookId,
      entryId,
      locale,
      medium,
      campaign,
      placementId: effectivePlacementId,
      recommendedPlan,
      occurredAt: new Date(),
    });
    // Guarantee the navigated URL and element_clicked carry the exact same entry_id and entry_at.
    event.currentTarget.href = freshLink.url;
    if (onOpenExternal) {
      event.preventDefault();
      onOpenExternal(freshLink.url);
    }
    if (!freshLink.attributed) return;
    trackOutboundClick({
      area,
      element,
      target: targetKind,
      link: freshLink,
    });
    if (rotateTimerRef.current !== null) {
      window.clearTimeout(rotateTimerRef.current);
    }
    rotateTimerRef.current = window.setTimeout(() => {
      rotateTimerRef.current = null;
      setEntryId(createTrackingEntryId());
    }, 0);
  };

  const standalone = useAppStore(s => s.standalone);
  const canCheckout = useAppStore(showPricing);
  const openModal = useAppStore(s => s.openModal);
  if (!standalone && targetKind !== 'go') {
    return (
      <Button
        type="button"
        variant={variant}
        disabled={!canCheckout}
        title={canCheckout ? undefined : getTranslations(locale).app.hostBillingUnavailable}
        size={size}
        data-hook-id={hookId}
        data-testid={testId}
        className={className}
        style={style}
        onClick={() => openModal('pricing', undefined, hookId)}
      >
        {icon}
        {children}
      </Button>
    );
  }
  if (!guest && dashboard && !billingWorkspaceId && !billingAccount?.personalWithoutWorkspace) {
    return (
      <Button type="button" disabled variant={variant} size={size} data-testid={testId} className={className} style={style}>
        {getTranslations(locale).app.confirmBillingWorkspace}
      </Button>
    );
  }
  return (
    <a
      href={renderedLink.url}
      target="_blank"
      rel="noopener noreferrer"
      data-odui-component="button"
      data-hook-id={hookId}
      data-attributed={renderedLink.attributed ? 'true' : 'false'}
      data-testid={testId}
      className={buttonClasses(variant, buttonSizes[size], className)}
      style={style}
      onClick={handleActivate}
      onAuxClick={(event) => {
        if (event.button === 1) {
          handleActivate(event);
        }
      }}
    >
      {icon}
      {children}
    </a>
  );
}
