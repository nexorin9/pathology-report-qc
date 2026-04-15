/**
 * CSV 可疑清单导出器
 * 将 ValidationResult[] 导出为 CSV 格式，包含：报告ID、患者ID、规则ID、规则名称、严重度、矛盾详情、建议处理方式
 */

import { writeFileSync } from 'fs';
import { resolve } from 'path';
import type { ValidationResult } from '../types/validation-rule.js';
import type { PathologyReport } from '../types/pathology-report.js';
import { builtInRules } from '../rules/built-in-rules.js';

export interface CsvReporterOptions {
  outputPath: string;
  fileName?: string;
}

/**
 * CSV 表头
 */
const CSV_HEADERS = [
  '报告ID',
  '患者ID',
  '规则ID',
  '规则名称',
  '严重度',
  '矛盾详情',
  '建议处理方式',
  '报告日期',
  '可疑字段',
];

/**
 * 转义 CSV 字段
 * 处理包含逗号、换行、引号的字段
 */
function escapeCsvField(value: string | undefined | null): string {
  if (value === undefined || value === null) {
    return '';
  }
  const str = String(value);
  // 如果字段包含逗号、换行或引号，需要用双引号包裹
  if (str.includes(',') || str.includes('\n') || str.includes('\r') || str.includes('"')) {
    // 双引号转义为两个双引号
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * 将 ValidationResult 转换为 CSV 行
 */
function resultToCsvRow(
  result: ValidationResult,
  reports: PathologyReport[],
  ruleMap: Map<string, { name: string; suggestion?: string }>
): string {
  const rule = ruleMap.get(result.ruleId);
  const ruleName = rule?.name || result.ruleId;
  const suggestion = rule?.suggestion || getDefaultSuggestion(result.severity);

  // 获取报告日期
  const report = reports.find(r => r.id === result.reportId);
  const reportDate = report?.reportDate || '-';

  // 格式化可疑字段
  let suspiciousFieldsStr = '';
  if (result.suspiciousFields) {
    const entries = Object.entries(result.suspiciousFields)
      .filter(([, val]) => val && val.trim())
      .map(([field, val]) => `${field}: ${val}`)
      .join('; ');
    suspiciousFieldsStr = entries;
  }

  const row = [
    escapeCsvField(result.reportId),
    escapeCsvField(result.patientId),
    escapeCsvField(result.ruleId),
    escapeCsvField(ruleName),
    escapeCsvField(result.severity),
    escapeCsvField(result.details),
    escapeCsvField(suggestion),
    escapeCsvField(reportDate),
    escapeCsvField(suspiciousFieldsStr),
  ];

  return row.join(',');
}

/**
 * 根据严重度获取默认建议
 */
function getDefaultSuggestion(severity: string): string {
  switch (severity) {
    case 'critical':
      return '【关键矛盾】请立即人工复核，确认是否为录入错误或诊断偏差';
    case 'warning':
      return '【警告】建议在24小时内复核报告内容';
    case 'info':
      return '【提示】请确认是否为正常变体或记录差异';
    default:
      return '请人工复核';
  }
}

/**
 * 生成 CSV 内容
 */
export function generateCsvContent(
  results: ValidationResult[],
  reports: PathologyReport[]
): string {
  // 构建规则映射（ruleId -> {name, suggestion}）
  const ruleMap = new Map<string, { name: string; suggestion?: string }>();
  for (const rule of builtInRules) {
    ruleMap.set(rule.ruleId, {
      name: rule.name,
      suggestion: (rule as any).suggestion,
    });
  }

  // 生成 CSV 行
  const headerRow = CSV_HEADERS.join(',');
  const dataRows = results.map(result => resultToCsvRow(result, reports, ruleMap));

  return [headerRow, ...dataRows].join('\n');
}

/**
 * 生成并保存 CSV 可疑清单
 */
export async function generateAndSaveCsv(
  results: ValidationResult[],
  reports: PathologyReport[],
  options: CsvReporterOptions
): Promise<string> {
  const { outputPath, fileName = 'suspicious-list.csv' } = options;

  const csvContent = generateCsvContent(results, reports);
  const fullPath = resolve(outputPath, fileName);
  writeFileSync(fullPath, csvContent, 'utf-8');

  return fullPath;
}

export default { generateCsvContent, generateAndSaveCsv };