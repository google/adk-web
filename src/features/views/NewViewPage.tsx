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

import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ROUTES, viewEditPath } from '../../routes.ts';
import { cn } from '../../lib/utils.ts';
import { Icon } from '../../styles/Icons.tsx';
import { Button } from '../../ui/foundation/Button.tsx';
import {
  ACC_CARD,
  ACC_CARD_HEADER,
  ACC_CARD_LEAD,
  ACC_CARD_MUTED,
  ACC_CARD_STATE_LAYER,
  ACC_CARD_TITLE,
} from '../../ui/shared/card.ts';
import { ACC_SECTION, ACC_SECTION_TITLE, ACC_SECTIONS } from '../../ui/shared/calm/calm.ts';
import { HeaderIconButton } from '../../ui/shared/HeaderIconButton.tsx';
import { VIZ_INK, VIZ_SERIES } from '../../ui/shared/dataviz/viz.ts';
import { ACC_FOCUS_RING } from '../../ui/shared/hoverInk.ts';
import { SegmentedSwitch } from '../../ui/shared/SegmentedSwitch.tsx';
import { ObjectCardGallery } from '../../sdk/patterns/index.ts';
import { PageFrame } from '../../platform/shared/PageFrame.tsx';
import { PanelHost, type PanelHostPanel } from '../../platform/shared/PanelHost.tsx';
import { useAppNavigate } from '../../platform/core/state.ts';
import {
  BUILTIN_VIEWS,
  DEFAULT_VIEW_ICON,
  DEFAULT_VIEW_SCOPE,
  VIEW_ENV_ALL,
  createDraftFromView,
  createDraftView,
  getAllViews,
  parseViewYaml,
  resolveViewIcon,
  saveCustomView,
  serializeViewYaml,
  type ViewSpec,
} from '../../platform/views/index.ts';
import {
  ACC_TOP_NAV_FLEET_OVERVIEW,
  ACC_VIEW_DIALOG_NEW_BLANK,
  ACC_VIEW_DIALOG_YAML_TITLE,
  ACC_VIEW_NEW_BLANK_DESC,
  ACC_VIEW_NEW_CREATE_FROM_YAML,
  ACC_VIEW_NEW_PREVIEW_EMPTY,
  ACC_VIEW_NEW_PREVIEW_TITLE,
  ACC_VIEW_NEW_STARTER_FLEET_DESC,
  ACC_VIEW_NEW_TAB_TEMPLATE,
  ACC_VIEW_NEW_TAB_YAML,
  ACC_VIEW_NEW_TEMPLATES_HEADING,
  ACC_VIEW_NEW_UNTITLED,
  ACC_VIEW_NEW_YAML_CARD_DESC,
  ACC_VIEW_NEW_YAML_CARD_TITLE,
  ACC_VIEW_PAGE_NEW_TITLE,
} from '../../copy.ts';
import { ViewYamlPanel, createStarterTemplateYaml } from './ViewYamlPanel.tsx';
import { SectionPreview } from './sectionRegistry.tsx';

type NewViewTab = 'template' | 'yaml';

type BlueprintKind = 'blank' | 'evaluations' | 'cost-cache' | 'errors' | 'fleet' | 'yaml';

interface BlueprintCardItem {
  readonly id: string;
  readonly kind: BlueprintKind;
  readonly sourceViewId?: string;
  readonly title: string;
  readonly description: string;
  readonly icon: string;
}

const BLANK_SPEC: ViewSpec = {
  id: 'custom-view',
  name: ACC_VIEW_DIALOG_NEW_BLANK,
  description: ACC_VIEW_NEW_BLANK_DESC,
  category: 'custom',
  builtin: false,
  scope: DEFAULT_VIEW_SCOPE,
  sections: [],
};

function buildBlueprintItems(): readonly BlueprintCardItem[] {
  const analytical: BlueprintCardItem[] = BUILTIN_VIEWS.filter((v) => v.category === 'analytical').map((view) => ({
    id: view.id,
    kind: (view.id === 'evaluations' || view.id === 'cost-cache' || view.id === 'errors'
      ? view.id
      : 'evaluations') as BlueprintKind,
    sourceViewId: view.id,
    title: view.name,
    description: view.description,
    icon: resolveViewIcon(view.icon),
  }));
  return [
    {
      id: 'blank',
      kind: 'blank',
      title: ACC_VIEW_DIALOG_NEW_BLANK,
      description: ACC_VIEW_NEW_BLANK_DESC,
      icon: 'add_2',
    },
    ...analytical,
    {
      id: 'fleet',
      kind: 'fleet',
      sourceViewId: 'fleet',
      title: ACC_TOP_NAV_FLEET_OVERVIEW,
      description: ACC_VIEW_NEW_STARTER_FLEET_DESC,
      icon: 'space_dashboard',
    },
    {
      id: 'yaml',
      kind: 'yaml',
      title: ACC_VIEW_NEW_YAML_CARD_TITLE,
      description: ACC_VIEW_NEW_YAML_CARD_DESC,
      icon: 'code',
    },
  ];
}

function starterSpecFor(id: string): ViewSpec {
  const found = BUILTIN_VIEWS.find((v) => v.id === id) ?? BUILTIN_VIEWS[0]!;
  return {
    ...found,
    id: `${found.id}-custom`,
    name: found.name,
    icon: resolveViewIcon(found.icon),
    category: 'custom',
    builtin: false,
  };
}

/**
 * Picks a unique tab name on Home: analytical templates are not tabs, so the first view keeps its template name
 * ("Evaluations", not "Evaluations copy"); if a Home tab already carries the name (such as "Fleet overview", or a
 * second view from the same template), appends "copy" (or a number) so tabs never collide.
 */
function nextBlueprintViewName(base: string, suffixWhenTaken: 'copy' | 'number'): string {
  const existing = new Set(
    getAllViews()
      .filter((v) => v.category === 'default' || v.category === 'custom')
      .map((v) => v.name.trim().toLowerCase()),
  );
  if (!existing.has(base.trim().toLowerCase())) return base;
  if (suffixWhenTaken === 'copy') {
    const copy = `${base} copy`;
    if (!existing.has(copy.toLowerCase())) return copy;
    let n = 2;
    while (existing.has(`${copy} ${n}`.toLowerCase())) n += 1;
    return `${copy} ${n}`;
  }
  let n = 2;
  while (existing.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

/** Full-width tonal SVG layout preview for each blueprint card (no wireframe strokes, one accent takeaway). */
const BlueprintSchematic: React.FC<{ readonly kind: BlueprintKind }> = ({ kind }) => {
  const stageFill = 'var(--sys-color-surface-dim)';
  const tileFill = 'var(--sys-color-surface-bright)';

  if (kind === 'blank') {
    return (
      <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
        <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
        <rect x="14" y="14" width="142" height="30" rx="6" fill={VIZ_INK.ghost} />
        <rect x="164" y="14" width="142" height="30" rx="6" fill={VIZ_INK.ghost} />
        <rect x="14" y="52" width="292" height="30" rx="6" fill={VIZ_INK.ghost} />
      </svg>
    );
  }

  if (kind === 'evaluations') {
    return (
      <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
        <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
        <rect x="12" y="12" width="144" height="30" rx="6" fill={tileFill} />
        <rect x="22" y="20" width="44" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="22" y="29" width="58" height="6" rx="3" fill={VIZ_SERIES[0]} />
        <rect x="164" y="12" width="144" height="30" rx="6" fill={tileFill} />
        <rect x="174" y="20" width="50" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="174" y="29" width="46" height="6" rx="3" fill={VIZ_INK.context} />
        <rect x="12" y="48" width="296" height="36" rx="6" fill={tileFill} />
        <rect x="22" y="56" width="276" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="22" y="56" width="218" height="4" rx="2" fill={VIZ_SERIES[0]} />
        <rect x="22" y="64" width="276" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="22" y="64" width="164" height="4" rx="2" fill={VIZ_SERIES[1]} />
        <rect x="22" y="72" width="276" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="22" y="72" width="108" height="4" rx="2" fill={VIZ_SERIES[2]} />
      </svg>
    );
  }

  if (kind === 'cost-cache') {
    return (
      <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
        <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
        <rect x="12" y="12" width="144" height="30" rx="6" fill={tileFill} />
        <rect x="22" y="20" width="38" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="22" y="29" width="60" height="6" rx="3" fill={VIZ_INK.context} />
        <rect x="164" y="12" width="144" height="30" rx="6" fill={tileFill} />
        <rect x="174" y="20" width="48" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="174" y="29" width="52" height="6" rx="3" fill={VIZ_INK.context} />
        <rect x="12" y="48" width="296" height="36" rx="6" fill={tileFill} />
        <path
          d="M22,80 L68,75 L114,77 L160,65 L206,68 L254,58 L298,53 L298,82 L22,82 Z"
          fill={VIZ_INK.accentWash}
        />
        <path
          d="M22,80 L68,75 L114,77 L160,65 L206,68 L254,58 L298,53"
          fill="none"
          stroke={VIZ_INK.accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (kind === 'errors') {
    return (
      <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
        <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
        {[0, 1, 2].map((idx) => {
          const x = 12 + idx * 101;
          return (
            <g key={idx}>
              <rect x={x} y="12" width="94" height="28" rx="6" fill={tileFill} />
              <rect x={x + 10} y="19" width="34" height="4" rx="2" fill={VIZ_INK.track} />
              <rect
                x={x + 10}
                y="27"
                width="44"
                height="6"
                rx="3"
                fill={idx === 0 ? VIZ_SERIES[0] : VIZ_INK.context}
              />
            </g>
          );
        })}
        <rect x="12" y="46" width="144" height="38" rx="6" fill={tileFill} />
        <path
          d="M22,76 L46,72 L70,62 L94,67 L118,56 L146,64"
          fill="none"
          stroke={VIZ_INK.accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="164" y="46" width="144" height="38" rx="6" fill={tileFill} />
        <rect x="174" y="55" width="96" height="4" rx="2" fill={VIZ_SERIES[1]} />
        <rect x="174" y="63" width="64" height="4" rx="2" fill={VIZ_SERIES[2]} />
        <rect x="174" y="71" width="44" height="4" rx="2" fill={VIZ_INK.context} />
      </svg>
    );
  }

  if (kind === 'fleet') {
    return (
      <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
        <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
        <rect x="12" y="12" width="174" height="72" rx="6" fill={tileFill} />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((idx) => {
          const col = idx % 4;
          const row = Math.floor(idx / 4);
          return (
            <circle
              key={idx}
              cx={42 + col * 38}
              cy={28 + row * 20}
              r="4.5"
              fill={
                idx === 2
                  ? VIZ_SERIES[0]
                  : idx === 5 || idx === 7
                    ? VIZ_SERIES[1]
                    : VIZ_INK.track
              }
            />
          );
        })}
        <rect x="194" y="12" width="114" height="33" rx="6" fill={tileFill} />
        <rect x="204" y="20" width="46" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="204" y="29" width="58" height="6" rx="3" fill={VIZ_INK.context} />
        <rect x="194" y="51" width="114" height="33" rx="6" fill={tileFill} />
        <rect x="204" y="59" width="54" height="4" rx="2" fill={VIZ_INK.track} />
        <rect x="204" y="68" width="40" height="5" rx="2.5" fill={VIZ_INK.context} />
      </svg>
    );
  }

  return (
    <svg aria-hidden viewBox="0 0 320 96" className="block aspect-[10/3] w-full rounded-small">
      <rect x="0" y="0" width="320" height="96" rx="8" fill={stageFill} />
      <rect x="12" y="12" width="296" height="72" rx="6" fill={tileFill} />
      <rect x="24" y="24" width="42" height="5" rx="2.5" fill={VIZ_SERIES[0]} />
      <rect x="74" y="24" width="96" height="5" rx="2.5" fill={VIZ_INK.track} />
      <rect x="38" y="38" width="52" height="5" rx="2.5" fill={VIZ_INK.context} />
      <rect x="98" y="38" width="114" height="5" rx="2.5" fill={VIZ_INK.track} />
      <rect x="52" y="52" width="58" height="5" rx="2.5" fill={VIZ_INK.context} />
      <rect x="118" y="52" width="82" height="5" rx="2.5" fill={VIZ_INK.track} />
      <rect x="52" y="66" width="44" height="5" rx="2.5" fill={VIZ_INK.context} />
      <rect x="104" y="66" width="66" height="5" rx="2.5" fill={VIZ_INK.track} />
    </svg>
  );
};

const YamlLivePreview: React.FC<{
  readonly view: ViewSpec | null;
  readonly errors: readonly string[];
}> = ({ view, errors }) => {
  // Each section renders through the one section registry (`sectionRegistry.tsx`), keeping full parity with Home.
  const previewBody = view ? (
    <div className={ACC_SECTIONS}>
      {view.sections.map((section) => (
        <SectionPreview key={section.id} viewId="preview" scope={view.scope} section={section} />
      ))}
    </div>
  ) : (
    <div className="flex flex-col gap-2 py-4">
      <p className="body-medium text-ui-on-surface-variant">{ACC_VIEW_NEW_PREVIEW_EMPTY}</p>
      {errors.map((err) => (
        <p key={err} className="body-small text-ui-error">
          {err}
        </p>
      ))}
    </div>
  );

  return (
    <div id="acc-view-new-preview" aria-label={ACC_VIEW_NEW_PREVIEW_TITLE} className={ACC_SECTION}>
      {previewBody}
    </div>
  );
};

export const NewViewPage: React.FC = () => {
  const navigate = useAppNavigate();
  const [params] = useSearchParams();
  const blueprintItems = useMemo(() => buildBlueprintItems(), []);
  const initialFrom = params.get('from');
  const initialTemplate =
    initialFrom && blueprintItems.some((item) => item.sourceViewId === initialFrom)
      ? initialFrom
      : 'evaluations';

  const [tab, setTab] = useState<NewViewTab>(() =>
    params.get('tab') === 'yaml' ? 'yaml' : 'template',
  );
  const [yamlPanelOpen, setYamlPanelOpen] = useState<boolean>(true);
  const [yamlPanelSignal, setYamlPanelSignal] = useState<number>(0);
  const [yamlDirty, setYamlDirty] = useState<boolean>(false);
  const [yamlSource, setYamlSource] = useState<string>(() => {
    if (initialFrom) {
      return serializeViewYaml(starterSpecFor(initialTemplate));
    }
    return createStarterTemplateYaml();
  });

  const activeStarterSpec = useMemo(() => starterSpecFor(initialTemplate), [initialTemplate]);
  const parsedYaml = useMemo(() => parseViewYaml(yamlSource), [yamlSource]);
  const previewView = tab === 'yaml' && parsedYaml.ok ? parsedYaml.view : null;

  const handleTabChange = (next: NewViewTab) => {
    if (next === 'yaml' && !yamlDirty && tab === 'template' && params.get('tab') !== 'yaml') {
      setYamlSource(initialFrom ? serializeViewYaml(activeStarterSpec) : createStarterTemplateYaml());
    }
    if (next === 'yaml') {
      setYamlPanelOpen(true);
      setYamlPanelSignal((n) => n + 1);
    }
    setTab(next);
  };

  const handleStartBlank = () => {
    const created = createDraftView({
      ...BLANK_SPEC,
      id: '',
      name: nextBlueprintViewName(ACC_VIEW_NEW_UNTITLED, 'number'),
      icon: DEFAULT_VIEW_ICON,
    });
    // The new view opens as an uncommitted draft in `/views/<id>/edit` until the user clicks Create view.
    navigate(viewEditPath(created.id), {
      view: '',
      app: '',
      scope: '',
      tab: '',
      from: '',
    });
  };

  const handlePickBlueprint = (card: BlueprintCardItem) => {
    if (card.kind === 'blank') {
      handleStartBlank();
      return;
    }
    if (card.kind === 'yaml') {
      handleTabChange('yaml');
      return;
    }
    if (!card.sourceViewId) return;
    const resolvedName = nextBlueprintViewName(card.title, 'copy');
    const created = createDraftFromView(card.sourceViewId, resolvedName, card.icon);
    navigate(viewEditPath(created.id), {
      view: '',
      app: '',
      scope: '',
      tab: '',
      from: '',
    });
  };

  const handleCreateFromYaml = () => {
    if (!parsedYaml.ok) return;
    const saved = saveCustomView({ ...parsedYaml.view, id: '' });
    navigate(ROUTES.DEV_TOOLS_ADK_HOME, {
      view: saved.id,
      env: saved.scope.env === VIEW_ENV_ALL ? '' : saved.scope.env,
      app: '',
      scope: '',
      tab: '',
      from: '',
    });
  };

  const yamlPanel: PanelHostPanel | null =
    tab === 'yaml' && yamlPanelOpen
      ? {
          id: 'new-view-yaml',
          title: ACC_VIEW_DIALOG_YAML_TITLE,
          body: (
            <ViewYamlPanel
              id="acc-view-new-yaml"
              embedded
              value={yamlSource}
              onChange={(next) => {
                setYamlDirty(true);
                setYamlSource(next);
              }}
              fallbackSpec={activeStarterSpec}
            />
          ),
        }
      : null;

  return (
    <PanelHost
      panel={yamlPanel}
      onClosePanel={() => setYamlPanelOpen(false)}
      storageKey="acc.newViewYamlPanelWidth.v1"
      defaultWidth={480}
      openSignal={yamlPanelSignal}
    >
      <PageFrame
        id="acc-view-new"
        title={tab === 'yaml' && previewView?.name ? previewView.name : ACC_VIEW_PAGE_NEW_TITLE}
        actions={
          tab === 'yaml' && !yamlPanelOpen ? (
            <HeaderIconButton
              id="acc-view-new-open-yaml"
              icon="code"
              label={ACC_VIEW_DIALOG_YAML_TITLE}
              onClick={() => {
                setYamlPanelOpen(true);
                setYamlPanelSignal((n) => n + 1);
              }}
            />
          ) : undefined
        }
        controls={
          <SegmentedSwitch
            id="acc-view-new-tab"
            label={ACC_VIEW_PAGE_NEW_TITLE}
            value={tab}
            onChange={(next) => handleTabChange(next as NewViewTab)}
            options={[
              { id: 'template', label: ACC_VIEW_NEW_TAB_TEMPLATE },
              { id: 'yaml', label: ACC_VIEW_NEW_TAB_YAML },
            ]}
          />
        }
        primary={
          tab === 'yaml' ? (
            <Button
              id="acc-view-new-yaml-submit"
              variant="accent"
              size="ui-small"
              disabled={!parsedYaml.ok}
              onClick={handleCreateFromYaml}
            >
              {ACC_VIEW_NEW_CREATE_FROM_YAML}
            </Button>
          ) : undefined
        }
      >
        {tab === 'template' ? (
          <section className={ACC_SECTION} aria-label={ACC_VIEW_NEW_TEMPLATES_HEADING}>
            <h2 className={ACC_SECTION_TITLE}>{ACC_VIEW_NEW_TEMPLATES_HEADING}</h2>
            <ObjectCardGallery id="acc-view-new-templates" count={blueprintItems.length} minWidth={300}>
              {(slot) => {
                const card = blueprintItems[slot.index]!;
                return (
                  <button
                    key={card.id}
                    id={`acc-view-starter-${card.id}`}
                    type="button"
                    onClick={() => handlePickBlueprint(card)}
                    style={slot.style}
                    className={cn(
                      ACC_CARD,
                      ACC_CARD_STATE_LAYER,
                      ACC_FOCUS_RING,
                      slot.className,
                      'relative cursor-pointer items-start text-left',
                    )}
                  >
                    <BlueprintSchematic kind={card.kind} />
                    <div className="flex w-full min-w-0 flex-col gap-1">
                      <span className={ACC_CARD_HEADER}>
                        <span className={ACC_CARD_LEAD}>
                          <Icon size={20} aria-hidden className="text-ui-on-surface-variant">
                            {card.icon}
                          </Icon>
                        </span>
                        <span className={cn(ACC_CARD_TITLE, 'truncate')}>{card.title}</span>
                      </span>
                      <span className={ACC_CARD_MUTED}>{card.description}</span>
                    </div>
                  </button>
                );
              }}
            </ObjectCardGallery>
          </section>
        ) : (
          <YamlLivePreview
            view={previewView}
            errors={parsedYaml.ok ? [] : parsedYaml.errors}
          />
        )}
      </PageFrame>
    </PanelHost>
  );
};
