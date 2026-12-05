import {
  sanitizeControlChars,
  StoryboardPlanSchema,
  type AspectRatio,
  type BaseLoopId,
  type ColorTheme,
  type KokoroVoiceId,
  type MoodPhase,
  type SceneCitation,
  type ScenePlan,
  type StickPose,
  type StoryboardPlan,
  type TransitionType,
  type VisualMode,
} from '../schemas/storyboard';
import type { CorpusSpan, NotebookSource } from '../types';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'into', 'your', 'they',
  'have', 'will', 'about', 'when', 'where', 'what', 'which', 'their', 'there',
  'then', 'than', 'because', 'every', 'just', 'more', 'most', 'very', 'also',
  'been', 'were', 'being', 'such', 'only', 'over', 'after', 'before', 'between',
]);

function extractSpanKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  const freq = new Map<string, number>();
  for (const w of words) {
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([w]) => w);
}

function cleanNoUrlText(raw: string): string {
  return sanitizeControlChars(raw.replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' '));
}

export function ingestTextSource(params: {
  title: string;
  text: string;
  kind: NotebookSource['kind'];
  domain?: string;
  sourceIndex: number;
}): NotebookSource {
  const sourceId = `S${params.sourceIndex + 1}`;
  const cleanTitle = cleanNoUrlText(params.title).slice(0, 100) || `Source ${params.sourceIndex + 1}`;
  const blocks = params.text
    .split(/\r?\n{2,}|\r?\n(?=[A-Z#])/)
    .map((b) => cleanNoUrlText(b))
    .filter((b) => b.length >= 20);

  const normalizedBlocks = blocks.length > 0 ? blocks : [cleanNoUrlText(params.text)].filter(Boolean);
  const spans: CorpusSpan[] = [];
  let activeHeading: string | undefined;

  normalizedBlocks.forEach((block, idx) => {
    const isHeading = block.length < 75 && !/[.!?]$/.test(block);
    if (isHeading && normalizedBlocks.length > 1) {
      activeHeading = block.slice(0, 80);
      return;
    }

    // Split overly long blocks into ~280-char spans for deterministic provenance
    if (block.length <= 340) {
      const spanIndex = spans.length + 1;
      spans.push({
        spanId: `${sourceId}:${spanIndex}`,
        sourceId,
        index: spanIndex,
        heading: activeHeading,
        text: block,
        keywords: extractSpanKeywords(block),
      });
    } else {
      const sentences = block.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [block];
      let buf = '';
      for (const s of sentences) {
        const next = buf ? `${buf} ${s.trim()}` : s.trim();
        if (next.length > 300 && buf) {
          const spanIndex = spans.length + 1;
          spans.push({
            spanId: `${sourceId}:${spanIndex}`,
            sourceId,
            index: spanIndex,
            heading: activeHeading,
            text: buf,
            keywords: extractSpanKeywords(buf),
          });
          buf = s.trim();
        } else {
          buf = next;
        }
      }
      if (buf) {
        const spanIndex = spans.length + 1;
        spans.push({
          spanId: `${sourceId}:${spanIndex}`,
          sourceId,
          index: spanIndex,
          heading: activeHeading,
          text: buf,
          keywords: extractSpanKeywords(buf),
        });
      }
    }
  });

  const wordCount = params.text.split(/\s+/).filter(Boolean).length;
  return {
    id: sourceId,
    title: cleanTitle,
    kind: params.kind,
    domain: params.domain,
    wordCount,
    spans: spans.slice(0, 120),
    createdAt: Date.now(),
  };
}

export function retrieveTopSpans(
  sources: NotebookSource[],
  query: string,
  maxSpans = 45
): Array<{ source: NotebookSource; span: CorpusSpan }> {
  const all: Array<{ source: NotebookSource; span: CorpusSpan; order: number }> = [];
  let order = 0;
  for (const source of sources) {
    for (const span of source.spans) {
      all.push({ source, span, order: order++ });
    }
  }

  // Full-context injection when corpus fits comfortably within budget (NotebookLM pattern)
  if (all.length <= maxSpans) {
    return all.map(({ source, span }) => ({ source, span }));
  }

  // Dense keyword / structural relevance fallback for large notebooks
  const qTerms = new Set(extractSpanKeywords(query));
  const scored = all.map((item) => {
    let score = item.span.index <= 2 ? 1.5 : 0; // intro boost
    if (item.span.heading) score += 0.5;
    for (const kw of item.span.keywords) {
      if (qTerms.has(kw)) score += 2.5;
    }
    if (/\d+%|\d{4}|\$\d+/.test(item.span.text)) score += 1.0; // factual data boost
    return { ...item, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSpans)
    .sort((a, b) => a.order - b.order)
    .map(({ source, span }) => ({ source, span }));
}

export type NotebookOverviewStyle = 'dual_host' | 'video_overview';

export interface NotebookOverviewOptions {
  title?: string;
  focusPrompt?: string;
  sources: NotebookSource[];
  overviewStyle: NotebookOverviewStyle;
  targetDurationSec: number; // e.g., 360-480 for 6-8 min
  aspectRatio: AspectRatio;
  colorTheme?: ColorTheme;
  hostAVoice?: KokoroVoiceId;
  hostBVoice?: KokoroVoiceId;
  baseLoop?: BaseLoopId;
}

const OVERVIEW_TRANSITIONS: TransitionType[] = ['fade', 'slide', 'zoom', 'wipe'];
const OVERVIEW_POSES: StickPose[] = ['explain', 'point', 'think', 'celebrate', 'walk'];

function selectEditorialMode(
  index: number,
  total: number,
  span: CorpusSpan
): VisualMode {
  if (index === 0 || index === total - 1) return 'kinetic_type';
  const numMatches = span.text.match(/\b\d+(?:\.\d+)?%?/g);
  if (numMatches && numMatches.length >= 2) return 'data_chart';
  if (index % 5 === 3) return 'quote_card';
  return index % 2 === 1 ? 'split_diagram' : 'rough_sketch';
}

function buildSceneElementsFromSpan(span: CorpusSpan, mode: VisualMode): string[] {
  if (mode === 'data_chart') {
    const nums = span.text.match(/\b\d+(?:\.\d+)?%?/g);
    if (nums && nums.length >= 2) {
      return nums.slice(0, 4).map((n, i) => `${span.keywords[i]?.toUpperCase() || `Point ${i + 1}`}: ${n}`);
    }
  }
  const sentences = (span.text.match(/[^.!?]+[.!?]+/g) || [span.text])
    .map((s) => cleanNoUrlText(s).slice(0, 76))
    .filter((s) => s.length >= 6);
  const elements: string[] = [];
  if (span.heading) elements.push(span.heading.slice(0, 72));
  for (const s of sentences) {
    if (elements.length < 4 && !elements.includes(s)) elements.push(s);
  }
  for (const kw of span.keywords) {
    if (elements.length < 4) elements.push(kw.toUpperCase());
  }
  return elements.length > 0 ? elements.slice(0, 4) : ['Key Insight', 'Source Grounded'];
}

function makeConversationalTurn(
  span: CorpusSpan,
  sourceTitle: string,
  turnIndex: number,
  isDualHost: boolean
): { speakerLabel?: string; narration: string } {
  const core = span.text.slice(0, 320);
  if (!isDualHost) {
    const lead = span.heading ? `${span.heading}. ` : '';
    return {
      narration: `${lead}${core}`.slice(0, 1400),
    };
  }

  const isHostA = turnIndex % 2 === 0;
  if (turnIndex === 0) {
    return {
      speakerLabel: 'Host A · Synthesizer',
      narration: `Let's unpack ${sourceTitle}. ${core}`.slice(0, 1400),
    };
  }
  if (isHostA) {
    const openers = [
      'Here is the key mechanism from the source:',
      'Building on that point,',
      'What stands out in the data is this:',
      'Looking deeper into that section,',
    ];
    return {
      speakerLabel: 'Host A · Synthesizer',
      narration: `${openers[turnIndex % openers.length]} ${core}`.slice(0, 1400),
    };
  }
  const clarifiers = [
    'Wait—so why does that matter in practice?',
    'That connects directly to the next finding:',
    'Right, and if we check the exact evidence,',
    'Let me verify that takeaway:',
  ];
  return {
    speakerLabel: 'Host B · Clarifier',
    narration: `${clarifiers[turnIndex % clarifiers.length]} ${core}`.slice(0, 1400),
  };
}

export function buildNotebookOverviewPlan(options: NotebookOverviewOptions): StoryboardPlan {
  const clampedTarget = Math.max(20, Math.min(1500, options.targetDurationSec));
  // Target ~8s per scene for rich, dynamic pacing without 8s static boredom
  const desiredSceneCount = Math.max(
    3,
    Math.min(90, Math.round(clampedTarget / 8))
  );

  const retrieved = retrieveTopSpans(
    options.sources,
    options.focusPrompt || options.title || '',
    Math.max(desiredSceneCount, 40)
  );

  const fallbackPool =
    retrieved.length > 0
      ? retrieved
      : [
          {
            source: {
              id: 'S1',
              title: 'Notebook Brief',
              kind: 'text' as const,
              wordCount: 12,
              spans: [],
              createdAt: Date.now(),
            },
            span: {
              spanId: 'S1:1',
              sourceId: 'S1',
              index: 1,
              heading: 'Overview',
              text: cleanNoUrlText(options.focusPrompt || 'Grounded synthesis from attached notebook sources.'),
              keywords: ['notebook', 'synthesis', 'grounded'],
            },
          },
        ];

  const isDualHost = options.overviewStyle === 'dual_host';
  const hostA = options.hostAVoice || 'af_heart';
  const hostB = options.hostBVoice || 'am_michael';
  const sceneDur = Number((clampedTarget / desiredSceneCount).toFixed(1));
  const clampedSceneDur = Math.max(3, Math.min(25, sceneDur));

  const scenes: ScenePlan[] = [];
  for (let i = 0; i < desiredSceneCount; i++) {
    const item = fallbackPool[i % fallbackPool.length];
    const mode = selectEditorialMode(i, desiredSceneCount, item.span);
    const turn = makeConversationalTurn(item.span, item.source.title, i, isDualHost);
    const citation: SceneCitation = {
      label: `[${item.span.spanId}]`,
      sourceId: item.source.id,
      spanId: item.span.spanId,
      sourceTitle: item.source.title.slice(0, 100),
      excerpt: item.span.text.slice(0, 220),
    };

    const moodPhase: MoodPhase =
      i === 0
        ? 'hook'
        : i === desiredSceneCount - 1
          ? 'reflect'
          : i % 4 === 2
            ? 'spike'
            : 'build';

    scenes.push({
      id: `nb-scene-${i + 1}`,
      index: i,
      minDurationSec: clampedSceneDur,
      narration: turn.narration,
      visualMode: mode,
      visualQuery: (item.span.keywords.slice(0, 3).join(' ') || 'research data diagram').slice(0, 120),
      visualElements: buildSceneElementsFromSpan(item.span, mode),
      overlayText: (item.span.heading || `${item.source.title} · ${citation.label}`).slice(0, 110),
      transitionIn: i === 0 ? 'fade' : OVERVIEW_TRANSITIONS[i % OVERVIEW_TRANSITIONS.length],
      moodPhase,
      cameraMotion: i % 2 === 0 ? 'ken_burns_in' : 'steadicam_float',
      ambientFx: i % 3 === 0 ? 'grid_drift' : i % 3 === 1 ? 'starfield_particles' : 'waveform_bars',
      colorTheme: options.colorTheme || 'midnight_tech',
      stickPose: OVERVIEW_POSES[i % OVERVIEW_POSES.length],
      voiceId: isDualHost ? (i % 2 === 0 ? hostA : hostB) : hostA,
      voiceSpeed: 1.0,
      baseLoop: options.baseLoop || 'BL-03',
      speakerLabel: turn.speakerLabel,
      citations: [citation],
    });
  }

  const title = cleanNoUrlText(
    options.title ||
      (options.sources.length === 1
        ? `${options.sources[0].title} — Overview`
        : `Notebook Synthesis (${options.sources.length} Sources)`)
  ).slice(0, 120);

  return StoryboardPlanSchema.parse({
    version: '1.0',
    title,
    aspectRatio: options.aspectRatio,
    targetDurationSec: clampedTarget,
    scenes,
    audioArc: [
      { phase: 'hook', baseLoop: options.baseLoop || 'BL-03', emotionalOverlay: 'EO-02' },
      { phase: 'build', baseLoop: options.baseLoop || 'BL-03' },
      { phase: 'spike', baseLoop: options.baseLoop || 'BL-04', eventTrigger: 'ET-02' },
      { phase: 'reflect', baseLoop: options.baseLoop || 'BL-02', emotionalOverlay: 'EO-05' },
    ],
    assumptions: [
      `NotebookLM Studio (${isDualHost ? 'Dual-Host' : 'Video Overview'}) over ${options.sources.length} source(s).`,
      `Dynamic ${clampedSceneDur}s scene pacing with span-level provenance citations.`,
    ],
  });
}

export function buildGroundedPromptEnvelope(
  sources: NotebookSource[],
  focusPrompt: string,
  targetDurationSec: number,
  overviewStyle: NotebookOverviewStyle
): string {
  const spans = retrieveTopSpans(sources, focusPrompt, 36);
  const corpusLines = spans.map(
    ({ source, span }) => `[${span.spanId}] (${source.title}${span.heading ? ` > ${span.heading}` : ''}): ${span.text}`
  );
  const sceneCountHint = Math.max(4, Math.min(75, Math.round(targetDurationSec / 8)));
  return [
    `MODE: NotebookLM ${overviewStyle === 'dual_host' ? 'Dual-Host Conversational Overview' : 'Structured Video Overview'}.`,
    `GOAL: ${focusPrompt || 'Synthesize the key insights, comparisons, and takeaways strictly from the cited sources below.'}`,
    `PACING: Generate ~${sceneCountHint} dynamic scenes (~8s each) rotating visualMode across split_diagram, rough_sketch, data_chart, kinetic_type, quote_card, and stick_character so visuals evolve every 8 seconds.`,
    `GROUNDING: Cite source span IDs like [S1:1] in overlayText. Do NOT invent facts outside the sources.`,
    `SOURCES:`,
    ...corpusLines,
  ]
    .join('\n')
    .slice(0, 19500);
}
