/**
 * CSV 格式病理报告解析器
 * 支持多种中文字段名变体的自动识别
 */

import { parse } from 'csv-parse';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { PathologyReport, LoaderResult, LoadError, LoadSummary } from '../types/index.js';
import type { FieldMapper } from '../config/field-mapper.js';

// 支持的字段名变体映射到标准字段名
const FIELD_NAME_VARIANTS: Record<string, keyof PathologyReport> = {
  // 报告编号
  '报告编号': 'id',
  '报告ID': 'id',
  '编号': 'id',
  '病理号': 'id',
  '病理编号': 'id',
  'report_id': 'id',
  'id': 'id',
  // 患者ID
  '患者ID': 'patientId',
  '患者编号': 'patientId',
  'patient_id': 'patientId',
  'patientid': 'patientId',
  // 报告日期
  '报告日期': 'reportDate',
  '日期': 'reportDate',
  'report_date': 'reportDate',
  // 肉眼描述
  '肉眼描述': 'grossDescription',
  '大体描述': 'grossDescription',
  '肉眼所见': 'grossDescription',
  '大体观察': 'grossDescription',
  'gross_description': 'grossDescription',
  'gross': 'grossDescription',
  // 镜下描述
  '镜下描述': 'microscopicDescription',
  '显微镜描述': 'microscopicDescription',
  '镜下所见': 'microscopicDescription',
  'microscopic_description': 'microscopicDescription',
  'micro': 'microscopicDescription',
  // 诊断结论
  '诊断结论': 'diagnosisConclusion',
  '诊断': 'diagnosisConclusion',
  '病理诊断': 'diagnosisConclusion',
  'diagnosis_conclusion': 'diagnosisConclusion',
  'diagnosis': 'diagnosisConclusion',
  // 标本类型
  '标本类型': 'specimenType',
  '标本': 'specimenType',
  'specimen_type': 'specimenType',
  'specimen': 'specimenType',
  // 报告医师
  '报告医师': 'reportingPathologist',
  '病理医师': 'reportingPathologist',
  '医师': 'reportingPathologist',
  'doctor': 'reportingPathologist',
  'reporting_pathologist': 'reportingPathologist',
};

const STANDARD_FIELDS: (keyof PathologyReport)[] = [
  'id',
  'patientId',
  'reportDate',
  'grossDescription',
  'microscopicDescription',
  'diagnosisConclusion',
  'specimenType',
  'reportingPathologist',
];

/**
 * 规范化字段名
 * @param header 原始表头
 * @param fieldMapper 可选的字段映射器
 * @returns 标准字段名或null
 */
function normalizeFieldName(
  header: string,
  fieldMapper?: FieldMapper
): keyof PathologyReport | null {
  const trimmed = header.trim();

  // 优先使用用户自定义映射
  if (fieldMapper) {
    const customMapping = fieldMapper.getMapping();
    if (customMapping.has(trimmed)) {
      return customMapping.get(trimmed)!;
    }
  }

  // 其次使用内置变体映射
  return FIELD_NAME_VARIANTS[trimmed] || null;
}

/**
 * 解析日期格式
 * 支持：YYYY-MM-DD, YYYY/MM/DD, YYYY.MM.DD, YYYYMMDD
 */
function normalizeDate(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!trimmed) return '';

  // 尝试解析标准格式
  const normalized = trimmed
    .replace(/\//g, '-')
    .replace(/\./g, '-');

  // 验证日期格式
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (dateRegex.test(normalized)) {
    return normalized;
  }

  // 尝试解析 YYYYMMDD 格式
  const compactRegex = /^(\d{4})(\d{2})(\d{2})$/;
  const compactMatch = normalized.match(compactRegex);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}-${compactMatch[3]}`;
  }

  return trimmed;
}

/**
 * 验证必填字段
 */
function validateRequiredFields(report: Partial<PathologyReport>, row: number): LoadError | null {
  const required: (keyof PathologyReport)[] = ['id', 'reportDate'];
  for (const field of required) {
    const value = report[field];
    if (!value || (typeof value === 'string' && !value.trim())) {
      return {
        row,
        message: `缺少必填字段: ${field}`,
        rawData: JSON.stringify(report),
      };
    }
  }
  return null;
}

/**
 * 将 CSV 行映射为 PathologyReport
 */
function mapRowToReport(
  row: Record<string, string>,
  fieldMapping: Map<string, keyof PathologyReport>
): { report: Partial<PathologyReport>; extra: Record<string, string> } {
  const report: Partial<PathologyReport> = {};
  const extra: Record<string, string> = {};

  for (const [csvHeader, value] of Object.entries(row)) {
    const standardField = fieldMapping.get(csvHeader);
    if (standardField) {
      if (standardField === 'reportDate') {
        (report as Record<string, string>)[standardField] = normalizeDate(value);
      } else {
        (report as Record<string, string>)[standardField] = value.trim();
      }
    } else {
      // 存储未映射的字段到 extra
      extra[csvHeader] = value.trim();
    }
  }

  return { report, extra };
}

/**
 * 将 CSV 内容解析为记录数组（使用 Promise 封装回调式 API）
 */
function parseCSVContent(content: string): Promise<Record<string, string>[]> {
  return new Promise((resolve, reject) => {
    parse(content, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }, (err, records) => {
      if (err) {
        reject(err);
      } else {
        resolve(records as Record<string, string>[]);
      }
    });
  });
}

/**
 * 解析 CSV 文件
 * @param filePath CSV 文件路径
 * @param fieldMapper 可选的字段映射器
 * @returns LoaderResult
 */
export async function parseCSV(filePath: string, fieldMapper?: FieldMapper): Promise<LoaderResult> {
  const errors: LoadError[] = [];
  const reports: PathologyReport[] = [];

  try {
    const fileContent = readFileSync(resolve(filePath), 'utf-8');
    const records = await parseCSVContent(fileContent);

    if (records.length === 0) {
      return {
        reports: [],
        errors: [{ row: 0, message: 'CSV 文件为空或不包含有效数据' }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    // 建立字段映射
    const headers = Object.keys(records[0]);
    const fieldMapping = new Map<string, keyof PathologyReport>();

    for (const header of headers) {
      const normalized = normalizeFieldName(header, fieldMapper);
      if (normalized) {
        fieldMapping.set(header, normalized);
      }
    }

    // 验证必要的字段是否都映射上了
    const mappedStandardFields = new Set(fieldMapping.values());
    const missingFields: string[] = [];
    for (const standardField of STANDARD_FIELDS) {
      if (!mappedStandardFields.has(standardField)) {
        missingFields.push(standardField);
      }
    }

    if (missingFields.length > 0) {
      errors.push({
        row: 0,
        message: `CSV 缺少必要字段: ${missingFields.join(', ')}，请检查表头名称或使用 --mapping 参数指定字段映射`,
      });
    }

    // 解析每一行数据
    for (let i = 0; i < records.length; i++) {
      const row = records[i];
      const rowNumber = i + 2; // CSV行号从2开始(1是表头)

      try {
        const { report: partialReport, extra } = mapRowToReport(row, fieldMapping);

        // 验证必填字段
        const requiredError = validateRequiredFields(partialReport, rowNumber);
        if (requiredError) {
          errors.push(requiredError);
          continue;
        }

        // 构建完整的 PathologyReport
        const fullReport: PathologyReport = {
          id: partialReport.id || '',
          patientId: partialReport.patientId || '',
          reportDate: partialReport.reportDate || '',
          grossDescription: partialReport.grossDescription || '',
          microscopicDescription: partialReport.microscopicDescription || '',
          diagnosisConclusion: partialReport.diagnosisConclusion || '',
          specimenType: partialReport.specimenType || '',
          reportingPathologist: partialReport.reportingPathologist || '',
          extra: Object.keys(extra).length > 0 ? extra : undefined,
        };

        reports.push(fullReport);
      } catch (err) {
        errors.push({
          row: rowNumber,
          message: `解析行数据失败: ${err instanceof Error ? err.message : String(err)}`,
          rawData: JSON.stringify(row).substring(0, 200),
        });
      }
    }

    const summary: LoadSummary = {
      total: records.length,
      success: reports.length,
      failed: records.length - reports.length,
    };

    return { reports, errors, summary };
  } catch (err) {
    return {
      reports: [],
      errors: [{
        row: 0,
        message: `读取 CSV 文件失败: ${err instanceof Error ? err.message : String(err)}`,
      }],
      summary: { total: 0, success: 0, failed: 0 },
    };
  }
}

export default parseCSV;