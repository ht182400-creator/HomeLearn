'use client';

/**
 * 动态解题讲解组件
 *
 * 以"分镜播放 + 逐幕解说"替代静态文字解析。
 * 视觉采用 SVG / KaTeX 逐步揭示，配合 Web Speech API 中文旁白。
 * 支持播放/暂停、上一幕/下一幕、进度跳转、语音开关。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  RotateCcw,
  Lightbulb,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GeometryShape, SolutionScene, SolutionScript } from '@/lib/solution/types';

/** 默认每幕停留时长（毫秒） */
const DEFAULT_SCENE_DURATION = 4000;
/** 语音播报速率 */
const SPEECH_RATE = 0.95;
/** 语音中文 */
const SPEECH_LANG = 'zh-CN';

interface AnimatedSolutionProps {
  /** 分镜脚本 */
  script: SolutionScript;
  /** 主题色 */
  accentColor?: string;
  /** 是否默认开启语音 */
  defaultSpeech?: boolean;
}

/**
 * 渲染 KaTeX 公式为 HTML
 */
function renderFormula(latex: string): string {
  try {
    return katex.renderToString(latex, {
      throwOnError: false,
      displayMode: true,
      output: 'html',
    });
  } catch {
    return '';
  }
}

/**
 * 渲染 SVG 几何图形
 */
function GeometryCanvas({ shapes }: { shapes: GeometryShape[] }) {
  return (
    <svg
      viewBox="0 0 100 100"
      className="w-full h-64 rounded-lg bg-slate-50 border border-slate-200"
      role="img"
      aria-label="几何演示图"
    >
      {shapes.map((shape, index) => {
        const common = {
          stroke: shape.stroke ?? '#475569',
          strokeWidth: 1.2,
          strokeDasharray: shape.dashed ? '3 2' : undefined,
          fill: shape.fill ?? 'none',
        };
        if (shape.kind === 'point') {
          return <circle key={index} cx={shape.x} cy={shape.y} r={shape.r ?? 1.5} fill={shape.stroke ?? '#475569'} />;
        }
        if (shape.kind === 'line') {
          return <line key={index} x1={shape.x} y1={shape.y} x2={shape.x2} y2={shape.y2} {...common} />;
        }
        if (shape.kind === 'circle') {
          return <circle key={index} cx={shape.x} cy={shape.y} r={shape.r ?? 10} {...common} />;
        }
        if (shape.kind === 'polygon' && shape.points) {
          return <polygon key={index} points={shape.points.map((p) => p.join(',')).join(' ')} {...common} />;
        }
        if (shape.kind === 'label') {
          return (
            <text key={index} x={shape.x} y={shape.y} fontSize={5} fill={shape.stroke ?? '#475569'}>
              {shape.text}
            </text>
          );
        }
        return null;
      })}
    </svg>
  );
}

/**
 * 动态解题讲解主组件
 */
export function AnimatedSolution({
  script,
  accentColor = '#4F46E5',
  defaultSpeech = false,
}: AnimatedSolutionProps) {
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(defaultSpeech);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  const scenes = script.scenes;
  const scene: SolutionScene | undefined = scenes[current];

  /**
   * 停止当前语音播报
   */
  const stopSpeech = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      utteranceRef.current = null;
    } catch {
      // 语音不可用时静默降级为文字讲解
    }
  }, []);

  /**
   * 朗读当前幕旁白
   */
  const speakScene = useCallback((target: SolutionScene) => {
    stopSpeech();
    if (!speechEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    try {
      const utterance = new SpeechSynthesisUtterance(target.narration);
      utterance.lang = SPEECH_LANG;
      utterance.rate = SPEECH_RATE;
      utterance.onend = () => { utteranceRef.current = null; };
      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    } catch {
      // 语音失败不影响画面讲解
    }
  }, [speechEnabled, stopSpeech]);

  /**
   * 跳转到指定幕
   */
  const goTo = useCallback((index: number) => {
    if (index < 0 || index >= scenes.length) return;
    setCurrent(index);
    const target = scenes[index];
    if (target) speakScene(target);
  }, [scenes, speakScene]);

  /**
   * 自动播放控制
   */
  useEffect(() => {
    if (!playing || !scene) {
      if (timerRef.current) clearTimeout(timerRef.current);
      return;
    }

    speakScene(scene);
    const duration = scene.durationMs ?? DEFAULT_SCENE_DURATION;
    timerRef.current = setTimeout(() => {
      if (current + 1 < scenes.length) {
        setCurrent(current + 1);
      } else {
        setPlaying(false);
      }
    }, duration);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [current, playing, scene, scenes.length, speakScene]);

  /**
   * 组件卸载时停止语音
   */
  useEffect(() => () => stopSpeech(), [stopSpeech]);

  /**
   * 从头重播
   */
  const replay = useCallback(() => {
    setCurrent(0);
    setPlaying(true);
  }, []);

  const formulaHtml = useMemo(() => {
    if (!scene) return '';
    if (scene.visual.kind === 'formula') return renderFormula(scene.visual.latex);
    if (scene.visual.kind === 'text' && scene.visual.formula) {
      return renderFormula(scene.visual.formula);
    }
    return '';
  }, [scene]);

  if (!scene) {
    return <p className="text-sm text-slate-500">暂无可演示的解题步骤</p>;
  }

  return (
    <div className="rounded-xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-white overflow-hidden">
      {/* 标题栏 */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-indigo-100">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5" style={{ color: accentColor }} />
          <div>
            <p className="text-sm font-semibold text-slate-800">{script.title}</p>
            <p className="text-xs text-slate-500">动态演示 · 第 {current + 1} / {scenes.length} 步</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSpeechEnabled((v) => !v)}
          className="p-2 rounded-lg text-slate-500 hover:bg-indigo-100 transition-colors"
          title={speechEnabled ? '关闭语音解说' : '开启语音解说'}
          aria-label={speechEnabled ? '关闭语音解说' : '开启语音解说'}
        >
          {speechEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>
      </div>

      {/* 画面区域 */}
      <div className="p-5 min-h-[220px]">
        <p className="text-xs font-medium mb-2" style={{ color: accentColor }}>{scene.title}</p>

        {scene.visual.kind === 'geometry' && <GeometryCanvas shapes={scene.visual.shapes} />}

        {scene.visual.kind === 'text' && (
          <p className="text-base leading-7 text-slate-700 whitespace-pre-line">{scene.visual.content}</p>
        )}

        {scene.visual.kind === 'formula' && (
          <p className="text-sm text-slate-600">{scene.visual.caption}</p>
        )}

        {formulaHtml && (
          <div
            className="mt-4 flex justify-center overflow-x-auto py-2 text-slate-900"
            dangerouslySetInnerHTML={{ __html: formulaHtml }}
          />
        )}

        {scene.visual.kind === 'geometry' && scene.visual.caption && (
          <p className="mt-3 text-sm text-slate-600">{scene.visual.caption}</p>
        )}
      </div>

      {/* 进度条 */}
      <div className="px-5 pb-3 flex gap-1">
        {scenes.map((item, index) => (
          <button
            key={item.id}
            type="button"
            onClick={() => goTo(index)}
            className={cn(
              'h-1.5 flex-1 rounded-full transition-colors',
              index <= current ? 'bg-indigo-500' : 'bg-slate-200'
            )}
            aria-label={`跳转到第 ${index + 1} 步`}
          />
        ))}
      </div>

      {/* 控制栏 */}
      <div className="flex items-center justify-between px-5 py-3 bg-white/70 border-t border-indigo-100">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => goTo(current - 1)}
            disabled={current === 0}
            className="p-2 rounded-lg text-slate-600 hover:bg-indigo-100 disabled:opacity-30"
            aria-label="上一步"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            className="p-2 rounded-lg text-white shadow-sm"
            style={{ backgroundColor: accentColor }}
            aria-label={playing ? '暂停' : '播放'}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => goTo(current + 1)}
            disabled={current + 1 >= scenes.length}
            className="p-2 rounded-lg text-slate-600 hover:bg-indigo-100 disabled:opacity-30"
            aria-label="下一步"
          >
            <SkipForward className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={replay}
            className="p-2 rounded-lg text-slate-600 hover:bg-indigo-100"
            aria-label="重新播放"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
        <span className="text-xs text-slate-500">点进度条可跳转任意步骤</span>
      </div>
    </div>
  );
}
