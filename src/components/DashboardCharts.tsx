import React, { useState } from 'react';
import { formatFCFA } from '../types';

export interface DeptDatum {
  label: string;
  count: number;
}

export interface ContractDatum {
  type: string;
  count: number;
  fillClass: string;
  swatchClass: string;
}

export interface PipelineDatum {
  stage: string;
  count: number;
}

export interface MonthlyCashDatum {
  moisLabel: string;
  entrees: number;
  sorties: number;
}

function getNiceIntegerTicks(maxVal: number): number[] {
  const safeMax = Math.max(1, maxVal);
  const step = safeMax <= 5 ? 1 : safeMax <= 12 ? 2 : safeMax <= 30 ? 5 : Math.ceil(safeMax / 5);
  const top = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) {
    ticks.push(v);
  }
  return ticks;
}

function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

// -----------------------------------------------------------------------------
// 1. Effectif par département (Barres horizontales)
// -----------------------------------------------------------------------------
export function DepartmentBarChart({
  data,
  onClickChart,
}: {
  data: DeptDatum[];
  onClickChart?: () => void;
}) {
  const [hovered, setHovered] = useState<DeptDatum | null>(null);

  const total = data.reduce((s, d) => s + d.count, 0);
  const maxVal = data.reduce((m, d) => Math.max(m, d.count), 0);
  const ticks = getNiceIntegerTicks(Math.max(2, maxVal));
  const axisMax = ticks[ticks.length - 1] || 2;

  const visibleData = data.slice(0, 9);
  const rowHeight = 28;
  const padTop = 8;
  const padBottom = 26;
  const padLeft = 148;
  const padRight = 18;
  const width = 440;
  const plotWidth = width - padLeft - padRight;
  const height = Math.max(180, padTop + visibleData.length * rowHeight + padBottom);

  return (
    <div className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Effectif par département
        </h3>
        {hovered ? (
          <span className="text-xs font-medium text-[#c94705] dark:text-[#ff9254] tabular-nums truncate">
            {hovered.label} : {hovered.count} ({total > 0 ? Math.round((hovered.count / total) * 100) : 0}%)
          </span>
        ) : (
          onClickChart && (
            <button
              type="button"
              onClick={onClickChart}
              className="text-xs font-medium text-slate-400 hover:text-[#c94705] dark:hover:text-[#ff9254] transition-colors"
            >
              Voir tout
            </button>
          )
        )}
      </div>

      {visibleData.length === 0 ? (
        <div className="flex-1 min-h-[210px] flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 text-center">
          Aucun salarié enregistré pour afficher la répartition par département.
        </div>
      ) : (
        <div className="flex-1 flex items-center">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-hidden select-none"
            role="img"
            aria-label="Graphique de l'effectif par département"
          >
            {/* Grille verticale */}
            {ticks.map((tick) => {
              const x = padLeft + (tick / axisMax) * plotWidth;
              return (
                <g key={tick}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={height - padBottom}
                    className="stroke-slate-200/80 dark:stroke-slate-800"
                    strokeWidth={1}
                  />
                  <text
                    x={x}
                    y={height - 6}
                    textAnchor="middle"
                    className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono tabular-nums"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Barres horizontales */}
            {visibleData.map((d, idx) => {
              const y = padTop + idx * rowHeight + 4;
              const barH = 19;
              const barW = Math.max(4, (d.count / axisMax) * plotWidth);
              const isHov = hovered?.label === d.label;

              return (
                <g
                  key={d.label}
                  className="cursor-pointer"
                  onMouseEnter={() => setHovered(d)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={onClickChart}
                >
                  <text
                    x={padLeft - 10}
                    y={y + barH / 2 + 4}
                    textAnchor="end"
                    className={`text-[11.5px] transition-colors ${
                      isHov
                        ? 'fill-slate-900 dark:fill-white font-semibold'
                        : 'fill-slate-600 dark:fill-slate-300'
                    }`}
                  >
                    {truncateLabel(d.label, 22)}
                  </text>
                  <rect
                    x={padLeft}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={3}
                    className={`transition-opacity ${
                      isHov
                        ? 'fill-[#cf4d07] dark:fill-[#ff8547] opacity-100'
                        : 'fill-[#e6590b] dark:fill-[#f0691e] opacity-95'
                    }`}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 2. Types de contrat (Anneau / Donut + Légende à droite)
// -----------------------------------------------------------------------------
function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.99) {
    // Cercle complet en deux arcs
    return [
      `M ${cx} ${cy - outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy + outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy - outerR}`,
      `M ${cx} ${cy - innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy + innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR}`,
      'Z',
    ].join(' ');
  }

  const startOuter = polarToCartesian(cx, cy, outerR, endAngle);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, endAngle);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = sweep <= 180 ? '0' : '1';

  return [
    'M', startOuter.x, startOuter.y,
    'A', outerR, outerR, 0, largeArc, 0, endOuter.x, endOuter.y,
    'L', endInner.x, endInner.y,
    'A', innerR, innerR, 0, largeArc, 1, startInner.x, startInner.y,
    'Z',
  ].join(' ');
}

export function ContractDonutChart({
  data,
  onClickChart,
}: {
  data: ContractDatum[];
  onClickChart?: () => void;
}) {
  const [hovered, setHovered] = useState<ContractDatum | null>(null);

  const nonZero = data.filter((d) => d.count > 0);
  const total = nonZero.reduce((s, d) => s + d.count, 0);

  let currentAngle = 0;
  const slices = nonZero.map((d) => {
    const angle = total > 0 ? (d.count / total) * 360 : 0;
    const startAngle = currentAngle;
    const endAngle = currentAngle + angle;
    currentAngle = endAngle;
    return { ...d, startAngle, endAngle };
  });

  return (
    <div className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Types de contrat
        </h3>
        {hovered ? (
          <span className="text-xs font-medium text-[#c94705] dark:text-[#ff9254] tabular-nums">
            {hovered.type} : {hovered.count} ({total > 0 ? Math.round((hovered.count / total) * 100) : 0}%)
          </span>
        ) : (
          <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
            {total} contrat(s)
          </span>
        )}
      </div>

      {total === 0 ? (
        <div className="flex-1 min-h-[210px] flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 text-center">
          Aucun contrat enregistré.
        </div>
      ) : (
        <div className="flex-1 flex flex-col sm:flex-row items-center justify-center gap-5 py-2">
          <div className="relative w-44 h-44 shrink-0">
            <svg
              viewBox="0 0 200 200"
              className="w-full h-full select-none"
              role="img"
              aria-label="Répartition des types de contrat"
            >
              {slices.map((s) => {
                const isHov = hovered?.type === s.type;
                const d = describeDonutArc(100, 100, isHov ? 92 : 88, 46, s.startAngle, s.endAngle);
                return (
                  <path
                    key={s.type}
                    d={d}
                    className={`${s.fillClass} stroke-white dark:stroke-slate-900 transition-all cursor-pointer`}
                    strokeWidth={2}
                    onMouseEnter={() => setHovered(s)}
                    onMouseLeave={() => setHovered(null)}
                    onClick={onClickChart}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {hovered ? hovered.count : total}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {hovered ? hovered.type : 'Total'}
              </span>
            </div>
          </div>

          <div className="w-full sm:w-auto space-y-2.5 min-w-0">
            {nonZero.map((d) => {
              const pct = Math.round((d.count / total) * 100);
              const isHov = hovered?.type === d.type;
              return (
                <button
                  key={d.type}
                  type="button"
                  onMouseEnter={() => setHovered(d)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={onClickChart}
                  className={`w-full flex items-center justify-between gap-3 text-xs text-left transition-opacity ${
                    hovered && !isHov ? 'opacity-55' : 'opacity-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-3 rounded-[2px] shrink-0 ${d.swatchClass}`}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                      {d.type}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {d.count} ({pct}%)
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// 3. Pipeline de recrutement (Barres verticales)
// -----------------------------------------------------------------------------
export function RecruitmentPipelineChart({
  data,
  onClickChart,
}: {
  data: PipelineDatum[];
  onClickChart?: () => void;
}) {
  const [hovered, setHovered] = useState<PipelineDatum | null>(null);

  const total = data.reduce((s, d) => s + d.count, 0);
  const maxVal = data.reduce((m, d) => Math.max(m, d.count), 0);
  const ticks = getNiceIntegerTicks(Math.max(1, maxVal));
  const axisMax = ticks[ticks.length - 1] || 1;

  const width = 420;
  const height = 240;
  const padTop = 14;
  const padBottom = 58;
  const padLeft = 32;
  const padRight = 14;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(34, Math.max(18, slotW * 0.62));

  return (
    <div className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Pipeline de recrutement
        </h3>
        {hovered ? (
          <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 tabular-nums">
            {hovered.stage} : {hovered.count} candidat(s)
          </span>
        ) : (
          <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
            {total} dossier(s)
          </span>
        )}
      </div>

      <div className="flex-1 flex items-center">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto overflow-hidden select-none"
          role="img"
          aria-label="Pipeline de recrutement par étape"
        >
          {/* Lignes horizontales */}
          {ticks.map((tick) => {
            const y = padTop + plotH - (tick / axisMax) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200/80 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Barres verticales */}
          {data.map((d, idx) => {
            const cx = padLeft + idx * slotW + slotW / 2;
            const x = cx - barW / 2;
            const barH = (d.count / axisMax) * plotH;
            const y = padTop + plotH - barH;
            const isHov = hovered?.stage === d.stage;

            return (
              <g
                key={d.stage}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(d)}
                onMouseLeave={() => setHovered(null)}
                onClick={onClickChart}
              >
                {/* Zone cliquable complète */}
                <rect
                  x={padLeft + idx * slotW}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  fill="transparent"
                />
                {barH > 0 && (
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={3}
                    className={`transition-opacity ${
                      isHov
                        ? 'fill-emerald-600 dark:fill-emerald-400'
                        : 'fill-[#4f7d2b] dark:fill-emerald-500'
                    }`}
                  />
                )}
                <text
                  x={cx}
                  y={padTop + plotH + 14}
                  textAnchor="end"
                  transform={`rotate(-35 ${cx} ${padTop + plotH + 14})`}
                  className={`text-[11px] ${
                    isHov
                      ? 'fill-slate-900 dark:fill-white font-semibold'
                      : 'fill-slate-600 dark:fill-slate-300'
                  }`}
                >
                  {d.stage}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// 4. Flux mensuels de trésorerie (pour Comptable / Admin si besoin)
// -----------------------------------------------------------------------------
export function CashflowMonthlyChart({
  data,
  onClickChart,
}: {
  data: MonthlyCashDatum[];
  onClickChart?: () => void;
}) {
  const [hovered, setHovered] = useState<MonthlyCashDatum | null>(null);
  const maxVal = data.reduce((m, d) => Math.max(m, d.entrees, d.sorties), 0);
  const safeMax = Math.max(100000, maxVal);

  const width = 440;
  const height = 220;
  const padTop = 14;
  const padBottom = 32;
  const padLeft = 12;
  const padRight = 12;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.min(20, Math.max(10, slotW * 0.28));

  return (
    <div className="min-w-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Flux de caisse mensuels
        </h3>
        {hovered ? (
          <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
            {hovered.moisLabel} : +{formatFCFA(hovered.entrees)} / -{formatFCFA(hovered.sorties)}
          </span>
        ) : (
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-[#4f7d2b] dark:bg-emerald-500" />
              Entrées
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-[2px] bg-red-600 dark:bg-red-400" />
              Sorties
            </span>
          </div>
        )}
      </div>

      {data.length === 0 ? (
        <div className="flex-1 min-h-[190px] flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 text-center">
          Aucune écriture comptable enregistrée.
        </div>
      ) : (
        <div className="flex-1 flex items-center">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto overflow-hidden select-none"
            role="img"
            aria-label="Flux mensuels de caisse"
          >
            {[0, 0.5, 1].map((ratio) => {
              const y = padTop + plotH - ratio * plotH;
              return (
                <line
                  key={ratio}
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200/80 dark:stroke-slate-800"
                  strokeWidth={1}
                />
              );
            })}

            {data.map((d, idx) => {
              const cx = padLeft + idx * slotW + slotW / 2;
              const hIn = (d.entrees / safeMax) * plotH;
              const hOut = (d.sorties / safeMax) * plotH;
              return (
                <g
                  key={d.moisLabel}
                  className="cursor-pointer"
                  onMouseEnter={() => setHovered(d)}
                  onMouseLeave={() => setHovered(null)}
                  onClick={onClickChart}
                >
                  <rect
                    x={padLeft + idx * slotW}
                    y={padTop}
                    width={slotW}
                    height={plotH}
                    fill="transparent"
                  />
                  {hIn > 0 && (
                    <rect
                      x={cx - barW - 2}
                      y={padTop + plotH - hIn}
                      width={barW}
                      height={hIn}
                      rx={2}
                      className="fill-[#4f7d2b] dark:fill-emerald-500"
                    />
                  )}
                  {hOut > 0 && (
                    <rect
                      x={cx + 2}
                      y={padTop + plotH - hOut}
                      width={barW}
                      height={hOut}
                      rx={2}
                      className="fill-red-600 dark:fill-red-400"
                    />
                  )}
                  <text
                    x={cx}
                    y={padTop + plotH + 18}
                    textAnchor="middle"
                    className="fill-slate-500 dark:fill-slate-400 text-[11px]"
                  >
                    {d.moisLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
