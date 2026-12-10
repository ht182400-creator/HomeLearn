'use client';

/**
 * 动态解题讲解演示页
 * @description 使用内置样例展示分镜播放、逐步解说与语音旁白效果
 */

import { AnimatedSolution } from '@/components/learning/animated-solution';
import { AppShell } from '@/components/layout/app-shell';
import type { SolutionScript } from '@/lib/solution/types';

/** 演示用分镜脚本：等腰三角形证明（参考 Manim 分镜节奏：先交代条件，再出辅助线，最后给结论） */
const DEMO_SCRIPT: SolutionScript = {
  questionId: 'demo-1',
  title: '等腰三角形：证明 AD ⊥ BC',
  source: 'manual',
  scenes: [
    {
      id: 's1',
      title: '读题与已知条件',
      narration: '已知三角形 ABC 中，AB 等于 AC，D 是底边 BC 的中点。我们要证明 AD 垂直于 BC。',
      visual: {
        kind: 'geometry',
        caption: '先看图形：一个等腰三角形，D 是底边中点。',
        shapes: [
          { kind: 'polygon', points: [[20, 80], [50, 20], [80, 80]], stroke: '#4F46E5' },
          { kind: 'point', x: 20, y: 80, text: 'B' },
          { kind: 'point', x: 50, y: 20, text: 'A' },
          { kind: 'point', x: 80, y: 80, text: 'C' },
          { kind: 'point', x: 50, y: 80, text: 'D' },
          { kind: 'label', x: 15, y: 72, text: 'AB = AC' },
        ],
      },
      durationMs: 5000,
    },
    {
      id: 's2',
      title: '连接 AD，构造两个三角形',
      narration: '连接 A 和 D。这样原三角形被分成三角形 ABD 和三角形 ACD 两个小三角形。',
      visual: {
        kind: 'geometry',
        caption: '注意：辅助线 AD 到这里才出现，避免提前透露思路。',
        shapes: [
          { kind: 'polygon', points: [[20, 80], [50, 20], [80, 80]], stroke: '#94A3B8' },
          { kind: 'line', x: 50, y: 20, x2: 50, y2: 80, stroke: '#F59E0B', dashed: true },
          { kind: 'label', x: 52, y: 50, text: '辅助线 AD' },
          { kind: 'label', x: 27, y: 55, text: '△ABD' },
          { kind: 'label', x: 63, y: 55, text: '△ACD' },
        ],
      },
      durationMs: 5000,
    },
    {
      id: 's3',
      title: '证明两个三角形全等',
      narration: '因为 AB 等于 AC，D 是中点所以 BD 等于 DC，而 AD 是公共边。由边边边判定，三角形 ABD 全等于三角形 ACD。',
      visual: {
        kind: 'text',
        content: 'AB = AC（已知）\nBD = DC（D 为中点）\nAD = AD（公共边）\n∴ △ABD ≌ △ACD（SSS）',
        formula: '\\triangle ABD \\cong \\triangle ACD',
      },
      durationMs: 7000,
    },
    {
      id: 's4',
      title: '得出结论',
      narration: '全等三角形的对应角相等，所以角 ADB 等于角 ADC。这两个角又组成平角，因此各自等于九十度，AD 垂直于 BC。证毕。',
      visual: {
        kind: 'text',
        content: '∠ADB = ∠ADC（全等对应角）\n∠ADB + ∠ADC = 180°（平角）\n∴ ∠ADB = ∠ADC = 90°',
        formula: 'AD \\perp BC',
      },
      durationMs: 7000,
    },
  ],
};

export default function DemoAnimationPage() {
  return (
    <AppShell variant="parent" title="动态解题讲解">
      <div className="max-w-4xl">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">动态解题讲解演示</h1>
          <p className="text-sm text-slate-600 mt-1">
            分镜驱动 · 逐步揭示 · 语音解说 —— 点击播放体验，或开启右上角语音按钮
          </p>
        </div>

        <AnimatedSolution script={DEMO_SCRIPT} defaultSpeech={false} />

        <div className="mt-6 rounded-xl bg-white/70 border border-slate-200 p-5 text-sm text-slate-600 leading-7">
          <p className="font-semibold text-slate-800 mb-2">这套方案解决什么问题？</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>静态文字解析一次给出全部结论，学生容易直接抄答案；分镜按“先条件 → 再辅助线 → 后结论”的节奏展开。</li>
            <li>语音解说与画面同步，适合视觉型/听觉型不同偏好的孩子。</li>
            <li>可暂停、回退、点进度条跳转，复习时不用从头看。</li>
            <li>数据与渲染分离，后续可由 AI 网关生成结构化分镜，无需改组件。</li>
          </ul>
        </div>
      </div>
    </AppShell>
  );
}
