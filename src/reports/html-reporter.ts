/**
 * HTML 质检报告生成器
 * 生成完整的 HTML 质检报告，包含统计概览、规则分布图表、矛盾明细表格
 */

import { mkdirSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import type { PathologyReport } from '../types/pathology-report.js';
import type { ValidationResult, Severity } from '../types/validation-rule.js';
import type { ValidationRule } from '../types/validation-rule.js';
import { builtInRules } from '../rules/built-in-rules.js';
import { getTranslations, type Language } from '../i18n/index.js';

export interface ReportData {
  totalReports: number;
  suspiciousReports: number;
  passRate: string;
  severitySummary: Record<Severity, number>;
  byRuleSummary: Record<string, number>;
  bySpecimenSeveritySummary: Record<string, Record<Severity, number>>;
  violations: ValidationResult[];
  reports: PathologyReport[];
  rules: ValidationRule[];
  generatedAt: string;
  patientTimelines: PatientTimeline[];
}

export interface HtmlReporterOptions {
  outputPath: string;
  fileName?: string;
  lang?: Language;
}

/**
 * 生成 SVG 柱状图（内联，不依赖外部库）
 */
function generateBarChart(
  data: { label: string; value: number; color: string }[],
  width: number = 600,
  height: number = 300,
  title: string = '',
  noDataText: string = '无数据'
): string {
  if (data.length === 0) return `<p class="no-data">${noDataText}</p>`;

  const maxValue = Math.max(...data.map(d => d.value), 1);
  const chartHeight = height - 60;
  const barWidth = Math.min(60, (width - 100) / data.length - 20);

  const bars = data.map((d, i) => {
    const barHeight = (d.value / maxValue) * chartHeight;
    const x = 50 + i * (barWidth + 20);
    const y = chartHeight - barHeight + 30;
    return `
      <rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" fill="${d.color}" rx="4">
        <title>${d.label}: ${d.value}次</title>
      </rect>
      <text x="${x + barWidth / 2}" y="${y - 8}" text-anchor="middle" class="chart-label">${d.value}</text>
      <text x="${x + barWidth / 2}" y="${height - 8}" text-anchor="middle" class="chart-x-label">${d.label}</text>
    `;
  }).join('');

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
    const y = chartHeight - ratio * chartHeight + 30;
    const val = Math.round(ratio * maxValue);
    return `
      <line x1="45" y1="${y}" x2="${width - 30}" y2="${y}" stroke="#e0e0e0" stroke-dasharray="4"/>
      <text x="40" y="${y + 4}" text-anchor="end" class="chart-y-label">${val}</text>
    `;
  }).join('');

  return `
    <svg width="${width}" height="${height}" class="bar-chart" viewBox="0 0 ${width} ${height}">
      ${title ? `<text x="${width / 2}" y="20" text-anchor="middle" class="chart-title">${title}</text>` : ''}
      ${gridLines}
      ${bars}
    </svg>
  `;
}

/**
 * 患者时间线数据
 */
interface PatientTimeline {
  patientId: string;
  reports: PathologyReport[];
  violations: ValidationResult[];
}

/**
 * 生成 SVG 时间轴视图（内联，不依赖外部库）
 */
function generateTimelineView(
  timelines: PatientTimeline[],
  height: number = 180,
  translations?: { diagnosisTimeline?: string; timelinePatient?: string; timelineReports?: string; timelineViolations?: string; timelineNoData?: string }
): string {
  const {
    diagnosisTimeline = '📅 诊断时间线（同一患者多次报告）',
    timelinePatient = '患者',
    timelineReports = '共',
    timelineNoData = '无时间线数据（需同一患者多份报告）'
  } = translations || {};

  if (timelines.length === 0) {
    return `<div class="timeline-card"><div class="no-data">${timelineNoData}</div></div>`;
  }

  const timelineCards = timelines.map(tl => {
    const { patientId, reports, violations } = tl;

    // 按日期排序
    const sortedReports = [...reports].sort((a, b) =>
      a.reportDate.localeCompare(b.reportDate)
    );

    const suspiciousIds = new Set(violations.map(v => v.reportId));
    const cardWidth = Math.max(600, sortedReports.length * 140 + 80);

    // 计算时间轴位置
    const nodeRadius = 12;
    const axisY = 70;
    const labelY = axisY + 35;
    const startX = 60;
    const endX = cardWidth - 40;
    const nodeSpacing = sortedReports.length > 1
      ? (endX - startX) / (sortedReports.length - 1)
      : 0;

    // 生成时间轴节点和连线
    const nodes = sortedReports.map((report, i) => {
      const x = sortedReports.length === 1 ? cardWidth / 2 : startX + i * nodeSpacing;
      const isSuspicious = suspiciousIds.has(report.id);
      const nodeColor = isSuspicious ? '#e53935' : '#43a047';
      const borderColor = isSuspicious ? '#b71c1c' : '#2e7d32';

      const diagnosisShort = report.diagnosisConclusion.length > 25
        ? report.diagnosisConclusion.substring(0, 25) + '…'
        : report.diagnosisConclusion;
      const specimenShort = report.specimenType;

      return `
        <circle cx="${x}" cy="${axisY}" r="${nodeRadius}" fill="${nodeColor}" stroke="${borderColor}" stroke-width="2">
          <title>${report.id}${isSuspicious ? ' ⚠️ 可疑' : ''}: ${report.reportDate}\n诊断: ${report.diagnosisConclusion}</title>
        </circle>
        <text x="${x}" y="${axisY}" text-anchor="middle" dominant-baseline="middle" fill="white" font-size="9" font-weight="bold">${i + 1}</text>
        <text x="${x}" y="${labelY}" text-anchor="middle" font-size="11" fill="#616161">${report.reportDate}</text>
        <text x="${x}" y="${labelY + 16}" text-anchor="middle" font-size="10" fill="#212121" font-weight="500">${specimenShort}</text>
        <text x="${x}" y="${labelY + 32}" text-anchor="middle" font-size="9" fill="#757575">
          <tspan x="${x}" dy="0">${diagnosisShort.substring(0, 20)}</tspan>
          ${diagnosisShort.length > 20 ? `<tspan x="${x}" dy="12">${diagnosisShort.substring(20, 40)}</tspan>` : ''}
        </text>
        ${isSuspicious ? `<text x="${x}" y="${axisY - 22}" text-anchor="middle" font-size="10" fill="#e53935" font-weight="bold">⚠️</text>` : ''}
      `;
    }).join('');

    // 生成连线
    let lines = '';
    if (sortedReports.length > 1) {
      for (let i = 0; i < sortedReports.length - 1; i++) {
        const x1 = startX + i * nodeSpacing;
        const x2 = startX + (i + 1) * nodeSpacing;
        lines += `<line x1="${x1 + nodeRadius}" y1="${axisY}" x2="${x2 - nodeRadius}" y2="${axisY}" stroke="#bdbdbd" stroke-width="3"/>`;
      }
    }

    const violationCount = violations.length;
    const badgeHtml = violationCount > 0
      ? `<span class="timeline-badge">${violationCount}条矛盾</span>`
      : '';

    return `
      <div class="timeline-card" data-patient="${patientId}">
        <div class="timeline-header">
          <span class="timeline-patient-id">${timelinePatient}: ${patientId}</span>
          ${badgeHtml}
          <span class="timeline-report-count">${timelineReports} ${sortedReports.length} 份报告</span>
        </div>
        <div class="timeline-scroll">
          <svg width="${cardWidth}" height="${height}" viewBox="0 0 ${cardWidth} ${height}">
            ${lines}
            ${nodes}
          </svg>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="timeline-section">
      <h3 class="section-title">${diagnosisTimeline}</h3>
      <div class="timeline-list">
        ${timelineCards}
      </div>
    </div>
  `;
}

/**
 * 生成 SVG 饼图
 */
function generatePieChart(
  data: { label: string; value: number; color: string }[],
  size: number = 280,
  noDataText: string = '无数据'
): string {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  if (total === 0) return `<p class="no-data">${noDataText}</p>`;

  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 20;
  const innerRadius = radius * 0.55;

  let currentAngle = -90;
  const slices = data.filter(d => d.value > 0).map(d => {
    const angle = (d.value / total) * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + angle;
    currentAngle = endAngle;

    const startRad = (startAngle * Math.PI) / 180;
    const endRad = (endAngle * Math.PI) / 180;

    const x1 = cx + radius * Math.cos(startRad);
    const y1 = cy + radius * Math.sin(startRad);
    const x2 = cx + radius * Math.cos(endRad);
    const y2 = cy + radius * Math.sin(endRad);

    const ix1 = cx + innerRadius * Math.cos(startRad);
    const iy1 = cy + innerRadius * Math.sin(startRad);
    const ix2 = cx + innerRadius * Math.cos(endRad);
    const iy2 = cy + innerRadius * Math.sin(endRad);

    const largeArc = angle > 180 ? 1 : 0;

    const path = [
      `M ${x1} ${y1}`,
      `A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`,
      `L ${ix2} ${iy2}`,
      `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${ix1} ${iy1}`,
      'Z'
    ].join(' ');

    const midAngle = ((startAngle + endAngle) / 2 * Math.PI) / 180;
    const labelR = radius * 0.75;
    const labelX = cx + labelR * Math.cos(midAngle);
    const labelY = cy + labelR * Math.sin(midAngle);
    const percent = ((d.value / total) * 100).toFixed(1);

    return `
      <path d="${path}" fill="${d.color}">
        <title>${d.label}: ${d.value} (${percent}%)</title>
      </path>
      ${angle > 15 ? `<text x="${labelX}" y="${labelY}" text-anchor="middle" class="pie-label" dominant-baseline="middle">${percent}%</text>` : ''}
    `;
  }).join('');

  const legend = data.map(d => `
    <div class="legend-item">
      <span class="legend-color" style="background:${d.color}"></span>
      <span class="legend-label">${d.label}</span>
      <span class="legend-value">${d.value}</span>
    </div>
  `).join('');

  return `
    <div class="pie-container">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        ${slices}
      </svg>
      <div class="pie-legend">${legend}</div>
    </div>
  `;
}

/**
 * 生成 SVG 堆叠柱图（科室×严重度）
 */
function generateStackedBarChart(
  data: { category: string; critical: number; warning: number; info: number }[],
  width: number = 600,
  height: number = 280,
  title: string = '',
  noDataText: string = '无数据',
  legendLabels?: { critical?: string; warning?: string; info?: string }
): string {
  if (data.length === 0) return `<p class="no-data">${noDataText}</p>`;
  const { critical: critLabel = '关键矛盾', warning: warnLabel = '警告', info: infoLabel = '提示' } = legendLabels || {};

  const chartHeight = height - 80;
  const barGroupWidth = Math.min(80, (width - 120) / data.length - 15);
  const startX = 70;
  const maxValue = Math.max(...data.map(d => d.critical + d.warning + d.info), 1);

  const categories = data.map((d, i) => {
    const x = startX + i * (barGroupWidth + 15);
    const total = d.critical + d.warning + d.info;

    const critHeight = (d.critical / maxValue) * chartHeight;
    const warnHeight = (d.warning / maxValue) * chartHeight;
    const infoHeight = (d.info / maxValue) * chartHeight;

    const baseY = chartHeight + 30;

    const critY = baseY - critHeight;
    const warnY = critY - warnHeight;
    const infoY = warnY - infoHeight;

    const label = d.category.length > 6 ? d.category.substring(0, 6) + '…' : d.category;

    return `
      <g class="bar-group" data-category="${d.category}">
        <rect x="${x}" y="${critY}" width="${barGroupWidth}" height="${critHeight}" fill="${severityColors.critical}" rx="2">
          <title>${d.category}: 关键矛盾 ${d.critical}</title>
        </rect>
        <rect x="${x}" y="${warnY}" width="${barGroupWidth}" height="${warnHeight}" fill="${severityColors.warning}" rx="2">
          <title>${d.category}: 警告 ${d.warning}</title>
        </rect>
        <rect x="${x}" y="${infoY}" width="${barGroupWidth}" height="${infoHeight}" fill="${severityColors.info}" rx="2">
          <title>${d.category}: 提示 ${d.info}</title>
        </rect>
        ${total > 0 ? `<text x="${x + barGroupWidth / 2}" y="${infoY - 6}" text-anchor="middle" class="chart-label">${total}</text>` : ''}
        <text x="${x + barGroupWidth / 2}" y="${height - 10}" text-anchor="middle" class="chart-x-label">${label}</text>
      </g>
    `;
  }).join('');

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
    const y = chartHeight - ratio * chartHeight + 30;
    const val = Math.round(ratio * maxValue);
    return `
      <line x1="65" y1="${y}" x2="${width - 20}" y2="${y}" stroke="#e0e0e0" stroke-dasharray="4"/>
      <text x="60" y="${y + 4}" text-anchor="end" class="chart-y-label">${val}</text>
    `;
  }).join('');

  return `
    <svg width="${width}" height="${height}" class="stacked-bar-chart" viewBox="0 0 ${width} ${height}">
      ${title ? `<text x="${width / 2}" y="20" text-anchor="middle" class="chart-title">${title}</text>` : ''}
      ${gridLines}
      ${categories}
    </svg>
    <div class="stacked-bar-legend">
      <div class="legend-item"><span class="legend-color" style="background:${severityColors.critical}"></span><span class="legend-label">${critLabel}</span></div>
      <div class="legend-item"><span class="legend-color" style="background:${severityColors.warning}"></span><span class="legend-label">${warnLabel}</span></div>
      <div class="legend-item"><span class="legend-color" style="background:${severityColors.info}"></span><span class="legend-label">${infoLabel}</span></div>
    </div>
  `;
}

/**
 * 严重度颜色映射
 */
const severityColors: Record<Severity, string> = {
  critical: '#e53935',
  warning: '#fb8c00',
  info: '#1e88e5',
};

/**
 * 生成 HTML 报告
 */
export function generateHtmlReport(data: ReportData, lang: Language = 'zh'): string {
  const { totalReports, passRate, severitySummary, byRuleSummary, bySpecimenSeveritySummary, violations, generatedAt, patientTimelines } = data;
  const t = getTranslations(lang);

  // 生成时间线视图
  const timelineViewHtml = generateTimelineView(patientTimelines, 180, {
    diagnosisTimeline: t.diagnosisTimeline,
    timelinePatient: t.timelinePatient,
    timelineReports: t.timelineReports,
    timelineViolations: t.timelineViolations,
    timelineNoData: t.timelineNoData,
  });

  // 准备柱状图数据（按规则ID分布）
  const ruleChartData = Object.entries(byRuleSummary).map(([ruleId, count]) => {
    const rule = builtInRules.find(r => r.ruleId === ruleId);
    const label = rule?.name || ruleId;
    return {
      label: label.length > 8 ? label.substring(0, 8) + '…' : label,
      value: count,
      color: severityColors[rule?.severity || 'info'],
    };
  });

  // 准备饼图数据（按严重度分布）
  const pieData: { label: string; value: number; color: string }[] = [
    { label: t.criticalLabel, value: severitySummary.critical, color: severityColors.critical },
    { label: t.warningLabel, value: severitySummary.warning, color: severityColors.warning },
    { label: t.infoLabel, value: severitySummary.info, color: severityColors.info },
  ];

  // 准备堆叠柱图数据（按标本类型×严重度分布）
  const stackedBarData = Object.entries(bySpecimenSeveritySummary).map(([specimen, sevCounts]) => ({
    category: specimen,
    critical: sevCounts.critical || 0,
    warning: sevCounts.warning || 0,
    info: sevCounts.info || 0,
  }));

  const barChartSvg = generateBarChart(ruleChartData, 650, 320, t.ruleDistribution, t.noData);
  const pieChartSvg = generatePieChart(pieData, 260, t.noData);
  const stackedBarChartSvg = generateStackedBarChart(stackedBarData, 650, 300, t.specimenSeverityDistribution, t.noData, {
    critical: t.criticalLabel,
    warning: t.warningLabel,
    info: t.infoLabel,
  });

  // 准备表格数据
  const violationRows = violations.map(v => {
    const rule = builtInRules.find(r => r.ruleId === v.ruleId);
    const report = data.reports.find(r => r.id === v.reportId);
    const severityClass = `severity-${v.severity}`;
    const severityLabel = v.severity === 'critical' ? t.criticalLabel : v.severity === 'warning' ? t.warningLabel : t.infoLabel;

    const suspiciousFieldsHtml = v.suspiciousFields
      ? Object.entries(v.suspiciousFields)
          .filter(([, val]) => val && val.trim())
          .map(([field, val]) => `<div class="sf-item"><span class="sf-field">${field}:</span> <span class="sf-value">${escapeHtml(val || '').substring(0, 80)}${(val || '').length > 80 ? '…' : ''}</span></div>`)
          .join('')
      : '';

    return `
      <tr class="violation-row ${severityClass}" data-severity="${v.severity}" data-rule="${v.ruleId}" data-date="${report?.reportDate || ''}">
        <td class="cell-report-id">${escapeHtml(v.reportId)}</td>
        <td class="cell-patient-id">${escapeHtml(v.patientId)}</td>
        <td class="cell-rule-name">${escapeHtml(rule?.name || v.ruleId)}</td>
        <td class="cell-severity"><span class="badge badge-${v.severity}">${severityLabel}</span></td>
        <td class="cell-details">${escapeHtml(v.details)}</td>
        <td class="cell-fields">${suspiciousFieldsHtml}</td>
        <td class="cell-date">${report?.reportDate || '-'}</td>
      </tr>
    `;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="${lang === 'en' ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${t.pageTitle}</title>
  <style>
    :root {
      --primary: #1976d2;
      --bg: #f5f7fa;
      --card-bg: #ffffff;
      --text: #212121;
      --text-secondary: #616161;
      --border: #e0e0e0;
      --critical: #e53935;
      --warning: #fb8c00;
      --info: #1e88e5;
      --pass: #43a047;
      --header-bg: linear-gradient(135deg, var(--primary), #1565c0);
      --shadow: 0 2px 8px rgba(0,0,0,0.08);
      --hover-bg: #fafafa;
    }

    [data-theme="dark"] {
      --bg: #1a1a2e;
      --card-bg: #16213e;
      --text: #e0e0e0;
      --text-secondary: #9e9e9e;
      --border: #2a2a4a;
      --shadow: 0 2px 8px rgba(0,0,0,0.3);
      --header-bg: linear-gradient(135deg, #0f3460, #16213e);
      --hover-bg: #1f1f3a;
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Microsoft YaHei', sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      padding: 20px;
      transition: background 0.3s, color 0.3s;
    }

    .container { max-width: 1400px; margin: 0 auto; }

    /* 导航栏 */
    .nav-bar {
      position: sticky;
      top: 0;
      z-index: 100;
      background: var(--card-bg);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 24px;
      box-shadow: var(--shadow);
    }
    .nav-bar a {
      color: var(--primary);
      text-decoration: none;
      font-size: 14px;
      padding: 4px 10px;
      border-radius: 4px;
      transition: background 0.2s;
    }
    .nav-bar a:hover { background: var(--hover-bg); }
    .nav-spacer { flex: 1; }
    .theme-toggle {
      background: var(--hover-bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 14px;
      font-size: 13px;
      cursor: pointer;
      color: var(--text);
      display: flex;
      align-items: center;
      gap: 6px;
      transition: background 0.2s, border-color 0.2s;
    }
    .theme-toggle:hover { border-color: var(--primary); }

    /* 头部 */
    .report-header {
      background: var(--header-bg);
      color: white;
      padding: 32px 40px;
      border-radius: 12px;
      margin-bottom: 24px;
    }
    .report-header h1 { font-size: 28px; margin-bottom: 8px; }
    .report-header .subtitle { opacity: 0.85; font-size: 14px; }

    /* 统计卡片 */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .stat-card {
      background: var(--card-bg);
      border-radius: 10px;
      padding: 20px 24px;
      box-shadow: var(--shadow);
      border-left: 4px solid var(--primary);
      transition: background 0.3s, box-shadow 0.3s;
    }
    .stat-card.critical { border-left-color: var(--critical); }
    .stat-card.warning { border-left-color: var(--warning); }
    .stat-card.info { border-left-color: var(--info); }
    .stat-card.pass { border-left-color: var(--pass); }
    .stat-value { font-size: 36px; font-weight: 700; color: var(--text); }
    .stat-label { font-size: 14px; color: var(--text-secondary); margin-top: 4px; }

    /* 图表区 */
    .charts-section {
      display: grid;
      grid-template-columns: 1fr 320px;
      gap: 20px;
      margin-bottom: 24px;
    }
    @media (max-width: 900px) {
      .charts-section { grid-template-columns: 1fr; }
    }
    .chart-card {
      background: var(--card-bg);
      border-radius: 10px;
      padding: 24px;
      box-shadow: var(--shadow);
      transition: background 0.3s, box-shadow 0.3s;
    }
    .chart-card h3 {
      font-size: 16px;
      color: var(--text-secondary);
      margin-bottom: 16px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }

    /* SVG图表样式 */
    .bar-chart { display: block; margin: 0 auto; }
    .chart-title { font-size: 14px; fill: var(--text-secondary); }
    .chart-label { font-size: 12px; fill: var(--text); font-weight: 600; }
    .chart-x-label { font-size: 11px; fill: var(--text-secondary); }
    .chart-y-label { font-size: 11px; fill: var(--text-secondary); }

    .pie-container { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; justify-content: center; }
    .pie-legend { display: flex; flex-direction: column; gap: 8px; }
    .legend-item { display: flex; align-items: center; gap: 8px; font-size: 13px; }
    .legend-color { width: 14px; height: 14px; border-radius: 3px; flex-shrink: 0; }
    .legend-label { color: var(--text-secondary); }
    .legend-value { font-weight: 600; }
    .pie-label { font-size: 12px; fill: white; font-weight: 600; }

    /* 堆叠柱图样式 */
    .stacked-bar-chart { display: block; margin: 0 auto; }
    .stacked-bar-legend {
      display: flex;
      justify-content: center;
      gap: 20px;
      margin-top: 12px;
    }
    .stacked-bar-legend .legend-item {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
    }

    /* 过滤控件 */
    .filter-bar {
      background: var(--card-bg);
      border-radius: 10px;
      padding: 16px 20px;
      margin-bottom: 16px;
      display: flex;
      gap: 12px;
      align-items: center;
      flex-wrap: wrap;
      box-shadow: var(--shadow);
      transition: background 0.3s;
    }
    .filter-bar label { font-size: 14px; color: var(--text-secondary); }
    .filter-bar select, .filter-bar input {
      padding: 6px 12px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 14px;
      background: var(--card-bg);
      color: var(--text);
    }
    .filter-bar select option { background: var(--card-bg); color: var(--text); }
    .filter-bar .filter-count { margin-left: auto; font-size: 14px; color: var(--text-secondary); }

    /* 表格 */
    .table-card {
      background: var(--card-bg);
      border-radius: 10px;
      box-shadow: var(--shadow);
      overflow: hidden;
      margin-bottom: 24px;
      transition: background 0.3s, box-shadow 0.3s;
    }
    .table-wrapper { overflow-x: auto; max-height: 600px; overflow-y: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    thead {
      background: var(--hover-bg);
      position: sticky;
      top: 0;
      z-index: 10;
    }
    th {
      padding: 12px 16px;
      text-align: left;
      font-weight: 600;
      color: var(--text-secondary);
      border-bottom: 2px solid var(--border);
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      position: relative;
    }
    th:hover { background: var(--border); }
    th.sorted::after { content: ' ▲'; font-size: 10px; }
    th.sorted.desc::after { content: ' ▼'; }

    td { padding: 10px 16px; border-bottom: 1px solid var(--border); vertical-align: top; color: var(--text); }
    tr:hover { background: var(--hover-bg); }
    tr.violation-row.hidden { display: none; }

    .badge {
      display: inline-block;
      padding: 3px 10px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge-critical { background: #ffebee; color: var(--critical); }
    [data-theme="dark"] .badge-critical { background: #3d1f1f; color: #ff6b6b; }
    .badge-warning { background: #fff3e0; color: var(--warning); }
    [data-theme="dark"] .badge-warning { background: #3d2f1a; color: #ffb347; }
    .badge-info { background: #e3f2fd; color: var(--info); }
    [data-theme="dark"] .badge-info { background: #1a2d3d; color: #64b5f6; }

    .sf-item { margin-bottom: 4px; font-size: 12px; }
    .sf-field { color: var(--text-secondary); }
    .sf-value { color: var(--text); }

    .cell-report-id, .cell-patient-id { font-family: 'Consolas', 'Courier New', monospace; font-size: 13px; }
    .cell-details { max-width: 300px; }

    /* 页脚 */
    .report-footer {
      text-align: center;
      padding: 24px;
      color: var(--text-secondary);
      font-size: 13px;
    }

    .no-data { color: var(--text-secondary); text-align: center; padding: 40px; font-size: 14px; }

    /* 时间线视图 */
    .timeline-section {
      background: var(--card-bg);
      border-radius: 10px;
      padding: 24px;
      margin-bottom: 24px;
      box-shadow: var(--shadow);
      transition: background 0.3s, box-shadow 0.3s;
    }
    .section-title {
      font-size: 16px;
      color: var(--text-secondary);
      margin-bottom: 16px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .timeline-list {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .timeline-card {
      background: var(--hover-bg);
      border-radius: 8px;
      padding: 16px;
      border: 1px solid var(--border);
      transition: background 0.3s, border-color 0.3s;
    }
    .timeline-header {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 12px;
      font-size: 13px;
    }
    .timeline-patient-id {
      font-weight: 600;
      color: var(--text);
    }
    .timeline-badge {
      background: #ffebee;
      color: var(--critical);
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 11px;
      font-weight: 600;
    }
    [data-theme="dark"] .timeline-badge {
      background: #3d1f1f;
      color: #ff6b6b;
    }
    .timeline-report-count {
      color: var(--text-secondary);
      margin-left: auto;
    }
    .timeline-scroll {
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .timeline-scroll::-webkit-scrollbar {
      height: 6px;
    }
    .timeline-scroll::-webkit-scrollbar-track {
      background: var(--hover-bg);
      border-radius: 3px;
    }
    .timeline-scroll::-webkit-scrollbar-thumb {
      background: var(--border);
      border-radius: 3px;
    }

    /* 打印样式 */
    @media print {
      body { background: white; color: black; padding: 0; }
      .nav-bar, .theme-toggle, .filter-bar, .report-footer { display: none !important; }
      .container { max-width: 100%; }
      .report-header { background: #1976d2 !important; color: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .stat-card, .chart-card, .table-card, .timeline-section { box-shadow: none; border: 1px solid #ddd; break-inside: avoid; }
      .table-wrapper { max-height: none; overflow: visible; }
      thead { position: relative; }
      tr:hover { background: white; }
      .badge-critical { background: #ffebee !important; }
      .badge-warning { background: #fff3e0 !important; }
      .badge-info { background: #e3f2fd !important; }
      .chart-card { page-break-inside: avoid; }
      a { text-decoration: none; color: inherit; }
    }

    /* 响应式：小屏幕 */
    @media (max-width: 600px) {
      .report-header { padding: 20px; }
      .report-header h1 { font-size: 22px; }
      .stat-value { font-size: 28px; }
      .stats-grid { grid-template-columns: repeat(2, 1fr); }
      .nav-bar a { font-size: 12px; padding: 4px 8px; }
      .filter-bar select, .filter-bar input { font-size: 12px; padding: 4px 8px; }
    }
  </style>
</head>
<body>
  <div class="container">
    <nav class="nav-bar" id="nav-bar">
      <a href="#overview">${t.navOverview}</a>
      <a href="#charts">${t.navCharts}</a>
      <a href="#timeline">${t.navTimeline}</a>
      <a href="#violations">${t.navViolations}</a>
      <div class="nav-spacer"></div>
      <button class="theme-toggle" id="theme-toggle" onclick="toggleTheme()" aria-label="${t.themeToggle}">
        <span id="theme-icon">🌙</span>
        <span id="theme-text">${t.themeDark}</span>
      </button>
    </nav>

    <section id="overview">
      <div class="report-header">
        <h1>${t.reportTitle}</h1>
        <div class="subtitle">${t.generatedAt}：${generatedAt} | ${t.version}</div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-value">${totalReports}</div>
          <div class="stat-label">${t.totalReports}</div>
        </div>
        <div class="stat-card critical">
          <div class="stat-value">${severitySummary.critical}</div>
          <div class="stat-label">${t.criticalViolations}</div>
        </div>
        <div class="stat-card warning">
          <div class="stat-value">${severitySummary.warning}</div>
          <div class="stat-label">${t.warnings}</div>
        </div>
        <div class="stat-card info">
          <div class="stat-value">${severitySummary.info}</div>
          <div class="stat-label">${t.infoMessages}</div>
        </div>
        <div class="stat-card pass">
          <div class="stat-value">${passRate}%</div>
          <div class="stat-label">${t.passRate}</div>
        </div>
      </div>
    </section>

    <section id="charts" class="charts-section">
      <div class="chart-card">
        <h3>${t.ruleDistribution}</h3>
        ${barChartSvg}
      </div>
      <div class="chart-card">
        <h3>${t.severityDistribution}</h3>
        ${pieChartSvg}
      </div>
    </section>

    <section id="stacked-chart">
      <div class="chart-card" style="margin-bottom: 24px;">
        <h3>${t.specimenSeverityDistribution}</h3>
        ${stackedBarChartSvg}
      </div>
    </section>

    <section id="timeline">
      ${timelineViewHtml}
    </section>

    <section id="violations">
      <div class="filter-bar">
        <label>${t.filterSeverity}：</label>
        <select id="filter-severity">
          <option value="all">${t.filterAll}</option>
          <option value="critical">${t.criticalLabel}</option>
          <option value="warning">${t.warningLabel}</option>
          <option value="info">${t.infoLabel}</option>
        </select>
        <label>${t.filterRule}：</label>
        <select id="filter-rule">
          <option value="all">${t.filterAllRules}</option>
          ${Object.entries(byRuleSummary).map(([ruleId,]) => {
            const rule = builtInRules.find(r => r.ruleId === ruleId);
            return `<option value="${ruleId}">${rule?.name || ruleId}</option>`;
          }).join('')}
        </select>
        <label>${t.filterSort}：</label>
        <select id="sort-by">
          <option value="severity">${t.sortBySeverity}</option>
          <option value="date">${t.sortByDate}</option>
          <option value="reportId">${t.sortByReportId}</option>
        </select>
        <span class="filter-count" id="visible-count">${t.filterAll.replace('全部', '显示')} ${violations.length} 条记录</span>
      </div>

      <div class="table-card">
        <div class="table-wrapper">
          <table id="violations-table">
            <thead>
              <tr>
                <th data-sort="reportId">${t.reportId}</th>
                <th data-sort="patientId">${t.patientId}</th>
                <th data-sort="ruleName">${t.ruleName}</th>
                <th data-sort="severity">${t.severity}</th>
                <th>${t.details}</th>
                <th>${t.suspiciousFields}</th>
                <th data-sort="date">${t.reportDate}</th>
              </tr>
            </thead>
            <tbody id="violations-body">
              ${violationRows || `<tr><td colspan="7" class="no-data">${t.noData}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <div class="report-footer">
      <p>${t.footerText} | ${t.footerDisclaimer}</p>
    </div>
  </div>

  <script>
    (function() {
      const tbody = document.getElementById('violations-body');
      const rows = Array.from(tbody.querySelectorAll('tr.violation-row'));
      const severitySelect = document.getElementById('filter-severity');
      const ruleSelect = document.getElementById('filter-rule');
      const sortSelect = document.getElementById('sort-by');
      const countSpan = document.getElementById('visible-count');

      const severityOrder = { critical: 0, warning: 1, info: 2 };

      function applyFilters() {
        const sev = severitySelect.value;
        const rule = ruleSelect.value;
        const sort = sortSelect.value;

        // Filter
        let visible = rows;
        if (sev !== 'all') visible = visible.filter(r => r.dataset.severity === sev);
        if (rule !== 'all') visible = visible.filter(r => r.dataset.rule === rule);

        // Sort
        visible.sort((a, b) => {
          if (sort === 'severity') {
            return severityOrder[a.dataset.severity] - severityOrder[b.dataset.severity];
          }
          if (sort === 'date') {
            return (b.dataset.date || '').localeCompare(a.dataset.date || '');
          }
          return a.dataset.reportId?.localeCompare(b.dataset.reportId || '');
        });

        // Reorder in DOM
        rows.forEach(r => r.classList.add('hidden'));
        visible.forEach(r => r.classList.remove('hidden'));
        visible.forEach(r => tbody.appendChild(r));

        countSpan.textContent = '显示 ' + visible.length + ' 条记录';
      }

      severitySelect.addEventListener('change', applyFilters);
      ruleSelect.addEventListener('change', applyFilters);
      sortSelect.addEventListener('change', applyFilters);

      // Initial sort by severity
      sortSelect.value = 'severity';
      applyFilters();

      // Theme toggle
      window.toggleTheme = function() {
        const html = document.documentElement;
        const themeIcon = document.getElementById('theme-icon');
        const themeText = document.getElementById('theme-text');
        const currentTheme = html.getAttribute('data-theme');

        if (currentTheme === 'dark') {
          html.removeAttribute('data-theme');
          themeIcon.textContent = '🌙';
          themeText.textContent = '${t.themeDark}';
        } else {
          html.setAttribute('data-theme', 'dark');
          themeIcon.textContent = '☀️';
          themeText.textContent = '${t.themeLight}';
        }
      };

      // Apply theme from URL param or localStorage
      const urlParams = new URLSearchParams(window.location.search);
      const langParam = urlParams.get('lang');
      const themeParam = urlParams.get('theme');
      if (themeParam === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.getElementById('theme-icon').textContent = '☀️';
        document.getElementById('theme-text').textContent = '${t.themeLight}';
      }
    })();
  </script>
</body>
</html>`;

  return html;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * 生成并保存 HTML 报告
 */
export async function generateAndSaveReport(
  reports: PathologyReport[],
  results: ValidationResult[],
  options: HtmlReporterOptions
): Promise<string> {
  const { outputPath, fileName = 'report.html', lang = 'zh' } = options;

  // 创建输出目录
  mkdirSync(outputPath, { recursive: true });

  // 计算统计
  const severitySummary = {
    critical: results.filter(r => r.severity === 'critical').length,
    warning: results.filter(r => r.severity === 'warning').length,
    info: results.filter(r => r.severity === 'info').length,
  };

  const byRuleSummary: Record<string, number> = {};
  for (const result of results) {
    byRuleSummary[result.ruleId] = (byRuleSummary[result.ruleId] || 0) + 1;
  }

  // 按标本类型×严重度汇总
  const bySpecimenSeveritySummary: Record<string, Record<Severity, number>> = {};
  for (const result of results) {
    const report = reports.find(r => r.id === result.reportId);
    if (report) {
      const specimen = report.specimenType || '未知';
      if (!bySpecimenSeveritySummary[specimen]) {
        bySpecimenSeveritySummary[specimen] = { critical: 0, warning: 0, info: 0 };
      }
      bySpecimenSeveritySummary[specimen][result.severity]++;
    }
  }

  const totalReports = reports.length;
  const passRate = totalReports > 0
    ? (((totalReports - new Set(results.map(r => r.reportId)).size) / totalReports) * 100).toFixed(1)
    : '100.0';

  // 构建患者时间线数据（仅包含多报告患者）
  const reportsByPatient = new Map<string, PathologyReport[]>();
  for (const report of reports) {
    const existing = reportsByPatient.get(report.patientId) || [];
    existing.push(report);
    reportsByPatient.set(report.patientId, existing);
  }

  const patientTimelines: PatientTimeline[] = [];
  for (const [patientId, patientReports] of reportsByPatient) {
    if (patientReports.length > 1) {
      const patientViolations = results.filter(v => v.patientId === patientId);
      patientTimelines.push({ patientId, reports: patientReports, violations: patientViolations });
    }
  }

  const reportData: ReportData = {
    totalReports,
    suspiciousReports: new Set(results.map(r => r.reportId)).size,
    passRate,
    severitySummary,
    byRuleSummary,
    bySpecimenSeveritySummary,
    violations: results,
    reports,
    rules: builtInRules,
    generatedAt: new Date().toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN'),
    patientTimelines,
  };

  const html = generateHtmlReport(reportData, lang);

  const fullPath = resolve(outputPath, fileName);
  writeFileSync(fullPath, html, 'utf-8');

  return fullPath;
}

export default { generateHtmlReport, generateAndSaveReport };
