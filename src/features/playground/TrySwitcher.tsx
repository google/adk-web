// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * The Playground's inline target switcher: Local and the agent's deployments are peers the chat talks to,
 * so the composer banner leads with a switcher from frame 1. The trigger names the active environment
 * (or deployment) behind its target glyph (primary ink when healthy, warning on Production, error when
 * unreachable), with a muted 20px `arrow_drop_down`.
 */
import React, { useMemo, useState } from 'react';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { Menu } from '../../ui/menu/Menu.tsx';
import { MenuDivider } from '../../ui/menu/MenuDivider.tsx';
import { MenuItem } from '../../ui/menu/MenuItem.tsx';
import { SkeletonBone, boneWidth } from '../../ui/feedback/Skeleton.tsx';
import { cn } from '../../lib/utils.ts';
import { TARGET_GLYPH, TARGET_LABEL } from '../../platform/core/format.ts';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { envKeyOf, envLabelOf } from '../../platform/fleet/agentDeploymentsModel.ts';
import { formatDeploymentOptions, rawEnvOf, stateLabelOf, type DeploymentOption } from '../../platform/fleet/deploymentOptions.ts';
import {
  ACC_ENV_LOCAL,
  ACC_ENV_PICKER,
  ACC_O30S_LOCAL_DETAIL,
  ADK_PAGE_DEPLOYMENT,
  ADK_PLAYGROUND_DEPLOY,
  ADK_TRY_SWITCHER_LOADING,
} from '../../copy.ts';

export { stateLabelOf };

const ID = 'adk-try-switcher';
const MENU_ID = `${ID}-menu`;
const OPTION = 'adk-try-option';

interface SwitcherRadioRow {
  id: string;
  optionKey: string;
  headline: string;
  supportingText: string;
  glyph: string;
  where: string;
  failed: boolean;
  disabled: boolean;
  selected: boolean;
  onSelect: () => void;
}

function buildSwitcherRows({
  mode,
  deploymentId,
  deploymentOptions,
  offerLocal,
  onPickLocal,
  onPickDeployment,
}: {
  mode: 'local' | 'try';
  deploymentId?: string;
  deploymentOptions: readonly DeploymentOption[];
  offerLocal: boolean;
  onPickLocal?: () => void;
  onPickDeployment: (deploymentId: string) => void;
}): { localRow: SwitcherRadioRow | null; deploymentRows: SwitcherRadioRow[] } {
  const localRow: SwitcherRadioRow | null =
    offerLocal && onPickLocal
      ? {
          id: `${OPTION}-local`,
          optionKey: 'local',
          headline: ACC_ENV_LOCAL,
          supportingText: ACC_O30S_LOCAL_DETAIL,
          glyph: 'laptop',
          where: 'local',
          failed: false,
          disabled: false,
          selected: mode === 'local',
          onSelect: () => {
            if (mode !== 'local') onPickLocal();
          },
        }
      : null;

  const deploymentRows: SwitcherRadioRow[] = deploymentOptions.map((opt) => {
    const picked = mode === 'try' && opt.id === deploymentId;
    return {
      id: `${OPTION}-${opt.id}`,
      optionKey: opt.optionKey,
      headline: opt.headline,
      supportingText: opt.supportingText,
      glyph: opt.glyph,
      where: opt.deployment.target,
      failed: opt.failed,
      disabled: opt.disabled,
      selected: picked,
      onSelect: () => {
        if (!picked) onPickDeployment(opt.id);
      },
    };
  });

  return { localRow, deploymentRows };
}

export interface TrySwitcherProps {
  /** Whether the chat targets Local or a deployed environment. */
  mode?: 'local' | 'try';
  /** The deployment the chat talks to when `mode === 'try'`, and its name as the banner says it. */
  deploymentId?: string;
  deploymentName?: string;
  /** The agent's deployments, as the Playground read them. */
  deployments: Deployment[];
  /** True while the initial deployments query is still resolving. */
  deploymentsPending?: boolean;
  /** `adk web` serves the agent here: the menu leads with Local. */
  offerLocal: boolean;
  /** True when the selected deployment/environment runtime could not be reached. */
  inTrouble?: boolean;
  /** True when the selected deployment is a Production tier environment. */
  isProd?: boolean;
  /** Prevents switching while a response is streaming or a live voice session is active. */
  disabled?: boolean;
  disabledReason?: string;
  /** Offers a Deploy shortcut when no deployments exist yet. */
  canDeploy?: boolean;
  onDeploy?: () => void;
  /** The trigger's anatomy in its container (the composer banner's switcher pill). */
  className: string;
  onPickLocal?: () => void;
  onPickDeployment: (deploymentId: string) => void;
}

export const TrySwitcher: React.FC<TrySwitcherProps> = ({
  mode = 'try',
  deploymentId = '',
  deploymentName: name = '',
  deployments,
  deploymentsPending = false,
  offerLocal,
  inTrouble = false,
  isProd: isProdProp = false,
  disabled = false,
  disabledReason,
  canDeploy = false,
  onDeploy,
  className,
  onPickLocal,
  onPickDeployment,
}) => {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  if (disabled && open) setOpen(false);
  const tray = anchor?.closest<HTMLElement>('[data-composer-banner]') ?? anchor;
  const rowInset = anchor && tray ? Math.round(anchor.getBoundingClientRect().left - tray.getBoundingClientRect().left) : 0;

  const formattedOptions = useMemo(() => formatDeploymentOptions(deployments), [deployments]);
  const { localRow, deploymentRows } = buildSwitcherRows({
    mode,
    deploymentId,
    deploymentOptions: formattedOptions,
    offerLocal,
    onPickLocal,
    onPickDeployment,
  });

  const currentOpt = mode === 'try' ? formattedOptions.find((o) => o.id === deploymentId) : undefined;
  const current = currentOpt?.deployment;
  const currentRawEnv = current ? rawEnvOf(current) : null;
  const currentEnvKey = mode === 'local' ? 'local' : currentRawEnv ? envKeyOf(currentRawEnv) : null;
  const currentTargetLabel = current ? TARGET_LABEL[current.target] : undefined;
  const currentInTrouble = mode === 'try' && (inTrouble || current?.state === 'failed');
  const currentIsProd = mode === 'try' && !currentInTrouble && (isProdProp || Boolean(currentOpt?.isProd));
  const triggerGlyph =
    mode === 'local'
      ? 'laptop'
      : currentIsProd
        ? 'warning'
        : current
          ? TARGET_GLYPH[current.target]
          : 'cloud';
  const triggerGlyphInk = currentInTrouble
    ? 'text-ui-error'
    : currentIsProd
      ? 'text-ui-warning'
      : 'text-ui-on-surface';
  const triggerText = mode === 'local' ? ACC_ENV_LOCAL : currentRawEnv ? envLabelOf(currentRawEnv) : name;
  const label =
    mode === 'local'
      ? `${ACC_ENV_PICKER}: ${ACC_ENV_LOCAL}, ${ACC_O30S_LOCAL_DETAIL}`
      : currentRawEnv
        ? `${ACC_ENV_PICKER}: ${[envLabelOf(currentRawEnv), currentTargetLabel, current ? stateLabelOf(current) : undefined, current?.region].filter(Boolean).join(', ')}`
        : `${ADK_PAGE_DEPLOYMENT}: ${[name, currentTargetLabel, current?.region].filter(Boolean).join(', ')}`;

  const close = () => {
    anchor?.focus();
    setOpen(false);
  };

  const showDeployAction = !deploymentsPending && deploymentRows.length === 0 && canDeploy && Boolean(onDeploy);
  const showLoadingSkeletons = deploymentsPending && deploymentRows.length === 0;
  const showDivider = Boolean(localRow) && (deploymentRows.length > 0 || showLoadingSkeletons || showDeployAction);
  const menuRows = [...(localRow ? [localRow] : []), ...deploymentRows];

  return (
    <>
      <Tooltip content={disabledReason} disabled={!disabled || !disabledReason}>
        <button
          ref={setAnchor}
          id={ID}
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? MENU_ID : undefined}
          aria-label={label}
          aria-disabled={disabled || undefined}
          data-try-env={currentEnvKey ?? undefined}
          onClick={() => {
            if (!disabled) setOpen((v) => !v);
          }}
          className={cn(className, open && 'bg-ui-state-pressed', disabled && 'cursor-default opacity-[0.38] no-state-layer')}
        >
          <Icon
            size={20}
            aria-hidden
            data-env-where={mode === 'local' ? 'local' : (current?.target ?? 'cloud')}
            className={cn('shrink-0', triggerGlyphInk)}
          >
            {triggerGlyph}
          </Icon>
          <span className="flex items-center gap-0.5">
            {triggerText}
            <Icon size={20} aria-hidden className="shrink-0 text-ui-on-surface-variant">
              arrow_drop_down
            </Icon>
          </span>
        </button>
      </Tooltip>
      <Menu
        id={MENU_ID}
        aria-labelledby={ID}
        anchorEl={tray}
        open={open}
        onClose={close}
        anchorInteractive
        rowInset={rowInset}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        {menuRows.map((row, idx) => (
          <React.Fragment key={row.id}>
            {idx === 1 && showDivider && <MenuDivider />}
            <MenuItem
              id={row.id}
              data-env-option={row.optionKey}
              role="menuitemradio"
              aria-checked={row.selected}
              headline={row.headline}
              supportingText={row.supportingText}
              leadingContent={
                <Icon data-env-where={row.where} className={row.failed ? 'text-ui-error' : undefined}>
                  {row.glyph}
                </Icon>
              }
              selectionType="single"
              selected={row.selected}
              disabled={row.disabled}
              onClick={() => {
                close();
                row.onSelect();
              }}
            />
          </React.Fragment>
        ))}
        {localRow && showDivider && deploymentRows.length === 0 && <MenuDivider />}
        {showLoadingSkeletons && (
          <div id={`${ID}-loading`} role="status" aria-label={ADK_TRY_SWITCHER_LOADING}>
            <span className="sr-only">{ADK_TRY_SWITCHER_LOADING}</span>
            {[0, 1].map((i) => (
              <MenuItem
                key={i}
                aria-hidden
                disabled
                headline={<SkeletonBone width={boneWidth(120, i)} delay={i * 80} />}
                supportingText={<SkeletonBone width={boneWidth(168, i)} delay={i * 80 + 40} />}
              />
            ))}
          </div>
        )}
        {showDeployAction && onDeploy && (
          <MenuItem
            id={`${OPTION}-deploy`}
            role="menuitem"
            headline={ADK_PLAYGROUND_DEPLOY}
            leadingSymbol="rocket_launch"
            onClick={() => {
              close();
              onDeploy();
            }}
          />
        )}
      </Menu>
    </>
  );
};
