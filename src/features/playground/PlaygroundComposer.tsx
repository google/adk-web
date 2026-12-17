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

import React, { useEffect, useId, useRef, useState } from 'react';
import { sourceOf } from '../../sdk/core/kernel/inputSource.ts';
import { AnimatePresence, motion, type TargetAndTransition } from 'framer-motion';
import { Button } from '../../ui/foundation/Button.tsx';
import { Icon } from '../../styles/Icons.tsx';
import { Tooltip } from '../../ui/tooltip/Tooltip.tsx';
import { PromptInput } from '../../ui/prompt/PromptInput.tsx';
import { ComposerIconButton, SendButton } from '../../ui/prompt/PromptActions.tsx';
import { StarterPrompts } from '../../ui/shared/StarterPrompts.tsx';
import { ACC_COMPOSER, ACC_COMPOSER_FADE_STYLE } from '../../ui/shared/composer.ts';
import { ACC_FOCUS_RING, ACC_HOVER_LAYER } from '../../ui/shared/hoverInk.ts';
import { ACC_EASE_GLIDE } from '../../ui/shared/motion.ts';
import { ACC_ELEVATION, ACC_RAISED_EDGE } from '../../ui/shared/elevation.ts';
import { cn } from '../../lib/utils.ts';
import { ACC_HOVER_CLOSE_MS, HoverCard, useHoverCard } from '../../ui/shared/calm/hoverCard.tsx';
import { RUNTIME_USER_ID } from '../../hub/index.ts';
import type { Deployment } from '../../platform/core/adkTypes.ts';
import { isProdDeployment } from '../../platform/fleet/deploymentOptions.ts';
import { ADK_ADD_MENU } from './addMenu.tsx';
import { TrySwitcher } from './TrySwitcher.tsx';
import type { ConversationSource } from './useConversation.ts';
import type { LiveStatus } from './live/useAdkLiveSession.ts';
import type { LiveAvatar } from './live/liveAvatar.ts';
import {
  ADK_LIVE_AGENT_RUNTIME,
  ADK_LIVE_AVATAR,
  ADK_LIVE_CAMERA,
  ADK_LIVE_CAPTION_CONNECTING,
  ADK_LIVE_CAPTION_IDLE,
  ADK_LIVE_CAPTION_LISTENING,
  ADK_LIVE_CAPTION_OPEN,
  ADK_LIVE_MIC,
  ADK_LIVE_MIC_NOT_LIVE,
  ADK_LIVE_SELF_VIEW,
  ADK_LIVE_START,
  ADK_LIVE_STOP,
  ADK_PLAYGROUND_CLOUD_PICK,
  ADK_PLAYGROUND_CLOUD_WHY,
  ADK_PLAYGROUND_CLOUD_WHY_LABEL,
  ADK_PLAYGROUND_COMPOSER,
  ADK_PLAYGROUND_COMPOSER_PROD,
  ADK_PLAYGROUND_NO_DEPLOYED_ENV,
  ADK_PLAYGROUND_NO_TARGET,
  ADK_PLAYGROUND_WAIT_FOR_REPLY,
  ADK_TRY_BANNER_PROD_LIVE,
  ADK_TRY_BANNER_PROD_LIVE_SAMPLE,
  ADK_TRY_BANNER_SAMPLE_ONLY,
  ADK_TRY_CHANGE_USER,
  ADK_TRY_SWITCH_BUSY,
  ADK_TRY_SWITCH_TO_LOCAL,
  BUTTON_TRY_AGAIN,
  adkTryBannerUnreachable,
} from '../../copy.ts';

/**
 * The banner's one action, first in its row: a 20px glyph
 * in the starter arrows' muted ink, 12px, then the label in Body S ink inside a 28px pill.
 */
const BANNER_PILL = `-my-1 inline-flex h-7 shrink-0 items-center gap-3 rounded-full body-small text-ui-on-surface ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`;
const BANNER_ACTION = `-mx-2 px-2 ${BANNER_PILL}`;
const BANNER_SWITCHER = `-ms-2 -me-1 ps-2 pe-1 ${BANNER_PILL}`;
const BANNER_INFO = `-my-1 -me-1 ms-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ui-on-surface ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`;
const BANNER_TEXT = 'min-w-0 flex-1 truncate py-[1.5px] body-small text-ui-on-surface-variant';
const BANNER_ERROR_TEXT = 'min-w-0 flex-1 py-[1.5px] body-small text-ui-error [text-wrap:pretty]';
const BANNER_ARRIVE = { duration: 0.15, ease: ACC_EASE_GLIDE };
const WHY_CARD_INSET = 12;

/** Why the person must pick a deployment for a cloud-only agent: the info button and its hover card. */
const BannerWhy: React.FC<{ why: string }> = ({ why }) => {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const hover = useHoverCard();
  const pressed = useRef(false);
  const descriptionId = useId();
  return (
    <>
      <button
        ref={setButton}
        id="adk-cloud-why"
        type="button"
        aria-label={ADK_PLAYGROUND_CLOUD_WHY_LABEL}
        aria-describedby={descriptionId}
        className={BANNER_INFO}
        onPointerEnter={(e) => {
          if (sourceOf(e) !== 'touch') hover.enter(e.currentTarget);
        }}
        onPointerLeave={() => hover.schedule(false, ACC_HOVER_CLOSE_MS)}
        onPointerDown={() => {
          pressed.current = true;
        }}
        onFocus={() => {
          if (!pressed.current) hover.schedule(true, 0);
        }}
        onBlur={() => {
          pressed.current = false;
          hover.schedule(false, 0);
        }}
        onClick={() => hover.show()}
      >
        <Icon size={20}>info</Icon>
      </button>
      <span id={descriptionId} className="sr-only">
        {why}
      </span>
      <AnimatePresence>
        {hover.open && button && (
          <HoverCard
            key="why"
            title={ADK_PLAYGROUND_CLOUD_WHY_LABEL}
            anchor={button}
            align="end"
            inset={WHY_CARD_INSET}
            marker="data-composer-why-card"
            onPointerEnter={hover.hold}
            onPointerLeave={() => hover.schedule(false, ACC_HOVER_CLOSE_MS)}
          >
            <span className="block [text-wrap:pretty]">{why}</span>
          </HoverCard>
        )}
      </AnimatePresence>
    </>
  );
};

function renderDeployedUser({
  identity,
  onEditUser,
}: {
  identity: string | null;
  onEditUser?: () => void;
}): React.ReactNode {
  if (!identity) return null;
  if (onEditUser) {
    return (
      <Tooltip content={ADK_TRY_CHANGE_USER}>
        <button
          id="adk-try-edit-user"
          type="button"
          data-composer-banner-user=""
          onClick={onEditUser}
          aria-label={`${ADK_TRY_CHANGE_USER}: ${identity}`}
          className={`-my-0.5 max-w-[240px] cursor-pointer truncate rounded-small px-1.5 py-0.5 body-small text-ui-on-surface-variant transition-colors hover:text-ui-on-surface ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`}
        >
          {identity}
        </button>
      </Tooltip>
    );
  }
  return (
    <span data-composer-banner-user="" className="max-w-[240px] truncate body-small text-ui-on-surface-variant">
      {identity}
    </span>
  );
}

/**
 * A banner attached to the top of the chat box: a `surface-dim`
 * tray 8px narrower than the box on each side (`mx-2`), 20px top corners concentric with the box (`rounded-t-[20px]`),
 * tucked 28px under the box (`-mb-7`), padding 12px on top (`pt-3`, 8px to the 28px pill) and 8px over the box
 * (`pb-9` = 8 + 28 tuck, 4px from the 28px pill to the box).
 */
const ComposerBanner: React.FC<{
  id?: string;
  lead?: React.ReactNode;
  action?: string;
  glyph?: string;
  onAction?: () => void;
  text?: React.ReactNode;
  trailing?: React.ReactNode;
  error?: boolean;
  trailingActions?: readonly { id: string; label: string; onClick: () => void }[];
  why?: string;
  pending?: boolean;
}> = ({ id, lead, action, glyph, onAction, text, trailing, error = false, trailingActions, why, pending = false }) => {
  const [waited] = useState(pending);
  return (
    <div id={action || lead ? undefined : id} data-composer-banner="" className="mx-2 -mb-7 rounded-t-[20px] bg-ui-surface-dim pb-9 pe-4 ps-4 pt-3">
      {pending ? (
        <div className="flex min-h-5 items-start gap-3" />
      ) : (
        <motion.div
          className={error ? 'flex min-h-5 flex-wrap items-start gap-x-3 gap-y-1.5' : 'flex min-h-5 flex-nowrap items-center gap-x-3'}
          initial={waited ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={BANNER_ARRIVE}
        >
          {lead ? (
            lead
          ) : action && onAction ? (
            <button id={id} type="button" onClick={onAction} className={BANNER_ACTION}>
              {glyph && (
                <Icon size={20} className="shrink-0 text-ui-on-surface-variant">
                  {glyph}
                </Icon>
              )}
              {action}
            </button>
          ) : (
            <Icon size={20} className="shrink-0 text-ui-on-surface-variant">
              info
            </Icon>
          )}
          {text && (
            <span
              data-composer-banner-text=""
              role={error ? 'alert' : undefined}
              data-composer-banner-error={error ? '' : undefined}
              className={error ? BANNER_ERROR_TEXT : BANNER_TEXT}
            >
              {text}
            </span>
          )}
          {trailing && <span className="ms-auto flex shrink-0 items-center">{trailing}</span>}
          {trailingActions && trailingActions.length > 0 && (
            <span className="-me-2 -my-1 flex shrink-0 items-center gap-1">
              {trailingActions.map((item) => (
                <Button
                  key={item.id}
                  id={item.id}
                  type="button"
                  variant="on-surface"
                  size="ui-xsmall"
                  onClick={item.onClick}
                >
                  {item.label}
                </Button>
              ))}
            </span>
          )}
          {why && <BannerWhy why={why} />}
        </motion.div>
      )}
    </div>
  );
};

/** Live-session caption above the chat box. */
const ComposerCaption: React.FC<{ icon: string; text: string; action?: string; onAction?: () => void; id: string; status?: boolean }> = ({
  icon,
  text,
  action,
  onAction,
  id,
  status,
}) => (
  <div className="flex items-center gap-2 px-6 pb-2 body-small text-ui-on-surface-variant">
    <Icon size={16} className="shrink-0">
      {icon}
    </Icon>
    <span className="min-w-0 truncate" role={status ? 'status' : undefined}>
      {text}
    </span>
    {action && onAction ? (
      <button
        id={id}
        type="button"
        onClick={onAction}
        className={`-mx-2 -my-1 shrink-0 rounded-full px-2 py-1 body-small text-[color:var(--sys-color-accent-fixed)] ${ACC_HOVER_LAYER} ${ACC_FOCUS_RING}`}
      >
        {action}
      </button>
    ) : null}
  </div>
);

/** The chat box's live controls, for an agent on a Live model. */
export interface LiveComposerControls {
  status: LiveStatus;
  micOn: boolean;
  /** The browser is still asking for the microphone. */
  micStarting: boolean;
  onStart: () => void;
  onStop: () => void;
  onToggleMic: () => void;
  /** The camera sends a frame a second (adk web's video mode); absent where there is no camera control. */
  camera?: {
    on: boolean;
    /** The browser is still asking for the camera. */
    starting: boolean;
    /** The camera's stream while it is on, for the self-view. */
    stream: MediaStream | null;
    onToggle: () => void;
  };
  /** The agent's avatar while it answers as a video (a camera session on Vertex AI); absent or null otherwise. */
  avatar?: LiveAvatar | null;
}

const LIVE_CAPTION: Record<LiveStatus, string> = {
  idle: ADK_LIVE_CAPTION_IDLE,
  connecting: ADK_LIVE_CAPTION_CONNECTING,
  open: ADK_LIVE_CAPTION_OPEN,
};

/** The microphone, in the chat box's action row: on, it streams to the live session. */
const LiveMicButton: React.FC<{ on: boolean; disabled: boolean; onToggle: () => void }> = ({ on, disabled, onToggle }) => (
  <Tooltip content={ADK_LIVE_MIC}>
    <ComposerIconButton
      id="adk-live-mic"
      variant="on-surface"
      selected={on}
      aria-label={ADK_LIVE_MIC}
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
    >
      <Icon rounded className="outline-icon">
        {on ? 'mic' : 'mic_off'}
      </Icon>
    </ComposerIconButton>
  </Tooltip>
);

/**
 * The microphone for an agent that has no live chat here: greyed, with a tooltip that says why. `aria-disabled`, not
 * `disabled`, as `SendButton` does it: a disabled button takes no hover or focus, so its tooltip could never show.
 */
const NoLiveMicButton: React.FC<{ reason: string }> = ({ reason }) => (
  <Tooltip content={reason}>
    <ComposerIconButton
      id="adk-live-mic-off"
      variant="on-surface"
      aria-label={ADK_LIVE_MIC}
      aria-disabled
      className="cursor-default no-state-layer"
    >
      <Icon rounded className="outline-icon opacity-[0.38]">
        mic
      </Icon>
    </ComposerIconButton>
  </Tooltip>
);

/** The camera, beside the live microphone: on, the agent sees a frame of the person a second. */
const LiveCameraButton: React.FC<{ on: boolean; disabled: boolean; onToggle: () => void }> = ({ on, disabled, onToggle }) => (
  <Tooltip content={ADK_LIVE_CAMERA}>
    <ComposerIconButton
      id="adk-live-camera"
      variant="on-surface"
      selected={on}
      aria-label={ADK_LIVE_CAMERA}
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
    >
      <Icon rounded className="outline-icon">
        {on ? 'videocam' : 'videocam_off'}
      </Icon>
    </ComposerIconButton>
  </Tooltip>
);

/** A live video tile: adk web's small framed tiles, floating with the overlay elevation. */
const LIVE_TILE = `pointer-events-auto rounded-large bg-ui-surface-dim object-cover ring-1 ring-inset ring-ui-on-surface-low ${ACC_ELEVATION.float}`;

/**
 * The agent's avatar, answering as a video with its voice (Vertex AI's Live Avatar): its player streams into this
 * element for as long as the session asks for an avatar. Not muted: the voice is in the video.
 */
const LiveAvatarView: React.FC<{ avatar: LiveAvatar }> = ({ avatar }) => {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    avatar.attach(video.current);
    return () => avatar.attach(null);
  }, [avatar]);
  return (
    <video
      id="adk-live-avatar"
      ref={video}
      aria-label={ADK_LIVE_AVATAR}
      playsInline
      autoPlay
      // Live Avatar streams portrait video (704 x 1280): a portrait tile, so nothing is cropped.
      className={cn(LIVE_TILE, 'aspect-[11/20] w-[128px]')}
    />
  );
};

/** The person's own camera while it is on, mirrored like a mirror, small at the chat box's end. */
const LiveSelfView: React.FC<{ stream: MediaStream }> = ({ stream }) => {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    // `autoPlay` starts it once the stream is attached.
    el.srcObject = stream;
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  return (
    <video
      id="adk-live-self-view"
      ref={video}
      aria-label={ADK_LIVE_SELF_VIEW}
      muted
      playsInline
      autoPlay
      className={cn(LIVE_TILE, 'aspect-video w-[160px] -scale-x-100')}
    />
  );
};

const NO_DEPLOYMENTS: Deployment[] = [];
const noop = () => {};

export interface PlaygroundComposerProps {
  app: string;
  agentName?: string;
  disabled?: boolean;
  source: ConversationSource;
  draft: string;
  onDraftChange: (text: string) => void;
  onSend: (text: string, files: File[]) => void;
  running: boolean;
  onStop: () => void;
  /** Starter prompts, shown above the chat box until the first message. */
  starters: string[];
  showStarters: boolean;
  composerRef: React.RefObject<{ focus: () => void } | null>;
  cloudOnly?: boolean;
  offerLocal?: boolean;
  deployments?: Deployment[];
  deploymentsPending?: boolean;
  /** Error message when the selected deployed runtime could not be reached. */
  deployedError?: string | null;
  /** Re-checks reachability of the selected deployed runtime. */
  onRetryDeployed?: () => void;
  sampleReplies?: boolean;
  onChooseDeployment?: () => void;
  /** Undefined when the agent has no local repo: Local is omitted from the switcher. */
  onLeaveTry?: () => void;
  onSwitchDeployment?: (deploymentId: string) => void;
  /** Prevents environment switches while a response or live call is active. */
  switchDisabled?: boolean;
  switchDisabledReason?: string;
  /** Allows local Playground users to edit which user ID deployed turns run as. */
  onEditUser?: () => void;
  /** Offers a Deploy action from the switcher menu when zero deployments exist. */
  canDeploy?: boolean;
  onDeploy?: () => void;
  /** Chat has nowhere to go (remote host, no deployed env): the chat box is replaced by the reason. */
  unavailable?: boolean;
  /** Local language runtime is not supported by agents-cli yet: the chat box is replaced by an action card. */
  localUnsupported?: { text: string; action?: string; onAction?: () => void };
  /** The session is read only (an eval trial's): the chat box is replaced by why, and a way to start a new session. */
  readOnly?: { text: string; action: string; onAction: () => void };
  /** Live controls: set for an agent on a Live model, whose turns go over a live session. */
  live?: LiveComposerControls;
  /** Controls an archetype module adds to the trailing row, before the microphone (`playground.composerAccessory`). */
  accessories?: React.ReactNode;
  /** The agent runs a Live model where live chat isn't offered (Agent Runtime): a caption says where it works. */
  liveUnsupported?: boolean;
  introAnimate?: TargetAndTransition;
}

/**
 * The Playground's chat box column, 720px max: starter prompts until the first message, then the shared composer
 * (`ACC_COMPOSER`: the design layer's two-row PromptInput). An always-on target switcher tray sits attached to the
 * box's top (`ComposerBanner` + `TrySwitcher`); live models keep their live caption and microphone button.
 */
export const PlaygroundComposer: React.FC<PlaygroundComposerProps> = ({
  app,
  agentName = app,
  disabled = false,
  source,
  draft,
  onDraftChange,
  onSend,
  running,
  onStop,
  starters,
  showStarters,
  composerRef,
  cloudOnly = false,
  offerLocal,
  deployments = NO_DEPLOYMENTS,
  deploymentsPending = false,
  deployedError = null,
  onRetryDeployed,
  sampleReplies = false,
  onChooseDeployment,
  onLeaveTry,
  onSwitchDeployment = noop,
  switchDisabled = false,
  switchDisabledReason = ADK_TRY_SWITCH_BUSY,
  onEditUser,
  canDeploy = false,
  onDeploy,
  unavailable,
  localUnsupported,
  readOnly,
  live,
  accessories,
  liveUnsupported,
  introAnimate,
}) => {
  const canPickLocal = offerLocal ?? Boolean(onLeaveTry);
  const activeDeployment = source.kind === 'try' ? deployments.find((d) => d.id === source.deploymentId) : undefined;
  const isProd = source.kind === 'try' && isProdDeployment(activeDeployment);
  const deployedIdentity =
    source.kind === 'try'
      ? (() => {
          const rawUser = source.displayUser !== undefined ? source.displayUser : source.userId;
          return rawUser && rawUser.trim() && rawUser.trim() !== RUNTIME_USER_ID ? rawUser.trim() : null;
        })()
      : null;
  const tryBannerText =
    source.kind === 'try'
      ? isProd
        ? sampleReplies
          ? ADK_TRY_BANNER_PROD_LIVE_SAMPLE
          : ADK_TRY_BANNER_PROD_LIVE
        : sampleReplies
          ? ADK_TRY_BANNER_SAMPLE_ONLY
          : undefined
      : undefined;
  const localBanner = (
    <ComposerBanner
      lead={
        <TrySwitcher
          mode="local"
          deployments={deployments}
          deploymentsPending={deploymentsPending}
          offerLocal={canPickLocal}
          disabled={switchDisabled}
          disabledReason={switchDisabledReason}
          canDeploy={canDeploy}
          onDeploy={onDeploy}
          className={BANNER_SWITCHER}
          onPickLocal={onLeaveTry}
          onPickDeployment={onSwitchDeployment}
        />
      }
    />
  );
  return (
    <div className="relative mx-auto w-full max-w-[720px]">
      <motion.div initial={false} animate={introAnimate}>
        {showStarters && !disabled && !unavailable && !localUnsupported && !readOnly && starters.length > 0 && (
          <StarterPrompts
            idPrefix="adk-starter"
            prompts={starters}
            travel={false}
            className="acc-touch-coarse flex max-h-[min(240px,34vh)] flex-col overflow-y-auto px-4 pb-2"
            onPick={(prompt) => {
              onDraftChange(prompt);
              requestAnimationFrame(() => composerRef.current?.focus());
            }}
          />
        )}
      </motion.div>
      {readOnly ? (
        <div id="adk-chat-read-only" role="status" className="flex items-center gap-3 rounded-extra-large bg-ui-surface-dim px-5 py-4">
          <Icon size={20} className="shrink-0 text-ui-on-surface-variant">
            visibility
          </Icon>
          <span className="min-w-0 flex-1 body-medium text-ui-on-surface">{readOnly.text}</span>
          <Button id="adk-chat-read-only-new" type="button" variant="on-surface" size="ui-xsmall" onClick={readOnly.onAction}>
            {readOnly.action}
          </Button>
        </div>
      ) : unavailable ? (
        <div id="adk-chat-unavailable" role="status" className="flex items-center gap-3 rounded-extra-large bg-ui-surface-dim px-5 py-4">
          <Icon size={20} className="shrink-0 text-ui-on-surface-variant">
            cloud_off
          </Icon>
          <span className="min-w-0 flex-1 body-medium text-ui-on-surface">{ADK_PLAYGROUND_NO_DEPLOYED_ENV}</span>
        </div>
      ) : localUnsupported ? (
        <>
          {deployments.length > 0 && localBanner}
          <div
            id="adk-chat-local-unsupported"
            role="status"
            className={cn(
              'relative flex items-center gap-3 rounded-extra-large px-5 py-4',
              deployments.length > 0 ? `bg-ui-surface-bright ${ACC_RAISED_EDGE}` : 'bg-ui-surface-dim',
            )}
          >
            <Icon size={20} className="shrink-0 text-ui-on-surface-variant">
              info
            </Icon>
            <span className="min-w-0 flex-1 body-medium text-ui-on-surface">{localUnsupported.text}</span>
            {localUnsupported.action && localUnsupported.onAction && (
              <Button
                id="adk-chat-local-unsupported-action"
                type="button"
                variant="on-surface"
                size="ui-xsmall"
                onClick={localUnsupported.onAction}
              >
                {localUnsupported.action}
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          {live ? (
            <ComposerCaption
              id={live.status === 'idle' ? 'adk-live-start' : 'adk-live-stop'}
              icon="graphic_eq"
              text={live.micOn ? ADK_LIVE_CAPTION_LISTENING : LIVE_CAPTION[live.status]}
              action={live.status === 'idle' ? ADK_LIVE_START : ADK_LIVE_STOP}
              onAction={live.status === 'idle' ? live.onStart : live.onStop}
              status
            />
          ) : liveUnsupported ? (
            <ComposerCaption id="adk-live-unsupported" icon="graphic_eq" text={ADK_LIVE_AGENT_RUNTIME} status />
          ) : null}
          {source.kind === 'try' ? (
            <ComposerBanner
              pending={!deployedError && deploymentsPending && !deployments.some((d) => d.id === source.deploymentId)}
              error={Boolean(deployedError)}
              lead={
                <TrySwitcher
                  mode="try"
                  deploymentId={source.deploymentId}
                  deploymentName={source.deploymentName}
                  deployments={deployments}
                  deploymentsPending={deploymentsPending}
                  offerLocal={canPickLocal}
                  inTrouble={Boolean(deployedError)}
                  isProd={isProd}
                  disabled={switchDisabled}
                  disabledReason={switchDisabledReason}
                  canDeploy={canDeploy}
                  onDeploy={onDeploy}
                  className={BANNER_SWITCHER}
                  onPickLocal={onLeaveTry}
                  onPickDeployment={onSwitchDeployment}
                />
              }
              text={
                deployedError
                  ? adkTryBannerUnreachable(source.deploymentName, deployedError)
                  : tryBannerText
              }
              trailing={deployedError ? undefined : renderDeployedUser({ identity: deployedIdentity, onEditUser })}
              trailingActions={
                deployedError
                  ? [
                      ...(onRetryDeployed ? [{ id: 'adk-try-retry', label: BUTTON_TRY_AGAIN, onClick: onRetryDeployed }] : []),
                      ...(canPickLocal && onLeaveTry ? [{ id: 'adk-try-back-local', label: ADK_TRY_SWITCH_TO_LOCAL, onClick: onLeaveTry }] : []),
                    ]
                  : undefined
              }
            />
          ) : cloudOnly && deploymentsPending ? (
            <ComposerBanner pending />
          ) : cloudOnly && onChooseDeployment ? (
            <ComposerBanner
              id="adk-cloud-choose"
              action={ADK_PLAYGROUND_CLOUD_PICK}
              glyph="rocket_launch"
              onAction={onChooseDeployment}
              why={ADK_PLAYGROUND_CLOUD_WHY.replace('{agent}', agentName)}
            />
          ) : cloudOnly ? (
            <ComposerBanner id="adk-cloud-none" text={ADK_PLAYGROUND_NO_TARGET.replace('{agent}', agentName)} />
          ) : (
            localBanner
          )}
          {(live?.avatar || live?.camera?.stream) && (
            // As in adk web, the avatar and the self-view sit side by side by the chat box. They float over the
            // thread's end instead of taking its room, and only the tiles themselves catch the pointer.
            <div id="adk-live-media" className="pointer-events-none absolute bottom-full right-4 z-10 mb-3 flex max-w-[calc(100%-32px)] items-end gap-2">
              {live.avatar && <LiveAvatarView avatar={live.avatar} />}
              {live.camera?.stream && <LiveSelfView stream={live.camera.stream} />}
            </div>
          )}
          <div className="acc-playground-composer">
            <PromptInput
              ref={composerRef}
              {...ACC_COMPOSER}
              value={draft}
              onPromptChange={onDraftChange}
              onSubmit={(prompt, attachments) => onSend(prompt, attachments.map((a) => a.file))}
              addMenu={ADK_ADD_MENU}
              // The kit's own microphone does nothing here: the Playground draws its own, live or greyed.
              hideMic
              loading={running && !draft.trim()}
              submitDisabled={running ? ADK_PLAYGROUND_WAIT_FOR_REPLY : undefined}
              trailingAccessory={
                live ? (
                  <>
                    {accessories}
                    {live.camera && (
                      <LiveCameraButton
                        on={live.camera.on}
                        disabled={live.camera.starting || live.status === 'connecting'}
                        onToggle={live.camera.onToggle}
                      />
                    )}
                    <LiveMicButton on={live.micOn} disabled={live.micStarting || live.status === 'connecting'} onToggle={live.onToggleMic} />
                  </>
                ) : (
                  <>
                    {accessories}
                    {running && draft.trim() && (
                      <SendButton loading onSend={noop} onCancel={onStop} />
                    )}
                    {/* Where the kit's microphone stood, and hidden when it was (a reply on its way, nothing typed). */}
                    {!(running && !draft.trim()) && (
                      <NoLiveMicButton reason={liveUnsupported ? ADK_LIVE_AGENT_RUNTIME : ADK_LIVE_MIC_NOT_LIVE} />
                    )}
                  </>
                )
              }
              onCancel={onStop}
              disabled={disabled}
              placeholder={(isProd ? ADK_PLAYGROUND_COMPOSER_PROD : ADK_PLAYGROUND_COMPOSER).replace('{agent}', agentName || '…')}
            />
          </div>
        </>
      )}
      {/* The thread's fade under the column's top edge; absolute, so it can come last. */}
      <div aria-hidden data-composer-fade className="pointer-events-none absolute inset-x-0 bottom-full" style={ACC_COMPOSER_FADE_STYLE} />
    </div>
  );
};
