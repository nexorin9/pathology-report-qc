/**
 * Excel 格式病理报告解析器
 * 支持 .xlsx 和 .xls 格式
 */

import { extname } from 'path';
import * as XLSX from 'xlsx';
import type { PathologyReport, LoaderResult, LoadError, LoadSummary } from '../types/index.js';
import type { FieldMapper } from '../config/field-mapper.js';

// 字段名变体映射（与 CSV loader 保持一致）
const FIELD_NAME_VARIANTS: Record<string, keyof PathologyReport> = {
  '报告编号': 'id',
  '报告ID': 'id',
  '编号': 'id',
  '病理号': 'id',
  '病理编号': 'id',
  'report_id': 'id',
  'id': 'id',
  '患者ID': 'patientId',
  '患者编号': 'patientId',
  'patient_id': 'patientId',
  'patientid': 'patientId',
  '报告日期': 'reportDate',
  '日期': 'reportDate',
  'report_date': 'reportDate',
  '肉眼描述': 'grossDescription',
  '大体描述': 'grossDescription',
  '肉眼所见': 'grossDescription',
  '大体观察': 'grossDescription',
  'gross_description': 'grossDescription',
  'gross': 'grossDescription',
  '镜下描述': 'microscopicDescription',
  '显微镜描述': 'microscopicDescription',
  '镜下所见': 'microscopicDescription',
  'microscopic_description': 'microscopicDescription',
  'micro': 'microscopicDescription',
  '诊断结论': 'diagnosisConclusion',
  '诊断': 'diagnosisConclusion',
  '病理诊断': 'diagnosisConclusion',
  'diagnosis_conclusion': 'diagnosisConclusion',
  'diagnosis': 'diagnosisConclusion',
  '标本类型': 'specimenType',
  '标本': 'specimenType',
  'specimen_type': 'specimenType',
  'specimen': 'specimenType',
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
 */
function normalizeDate(dateStr: string): string {
  if (!dateStr) return '';
  const trimmed = String(dateStr).trim();
  if (!trimmed) return '';

  // 如果是 Excel 日期序列号
  if (/^\d+$/.test(trimmed)) {
    const serialNum = parseInt(trimmed, 10);
    // Excel 日期序列号从 1900-01-01 开始，需要转换
    if (serialNum > 25569 && serialNum < 50000) {
      const utcDate = new Date((serialNum - 25569) * 86400 * 1000);
      const year = utcDate.getUTCFullYear();
      const month = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
      const day = String(utcDate.getUTCDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }

  // 尝试标准格式
  const normalized = trimmed.replace(/\//g, '-').replace(/\./g, '-');
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (dateRegex.test(normalized)) {
    return normalized;
  }

  // 尝试 YYYYMMDD 格式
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
 * 将 Excel 行映射为 PathologyReport
 */
function mapRowToReport(
  row: Record<string, unknown>,
  fieldMapping: Map<string, keyof PathologyReport>
): { report: Partial<PathologyReport>; extra: Record<string, string> } {
  const report: Partial<PathologyReport> = {};
  const extra: Record<string, string> = {};

  for (const [excelHeader, value] of Object.entries(row)) {
    const standardField = fieldMapping.get(excelHeader);
    if (standardField) {
      const strValue = value !== undefined && value !== null ? String(value).trim() : '';
      if (standardField === 'reportDate') {
        (report as Record<string, string>)[standardField] = normalizeDate(strValue);
      } else {
        (report as Record<string, string>)[standardField] = strValue;
      }
    } else {
      // 存储未映射的字段到 extra
      if (value !== undefined && value !== null) {
        extra[excelHeader] = String(value).trim();
      }
    }
  }

  return { report, extra };
}

/**
 * 解析 Excel 文件
 * @param filePath Excel 文件路径
 * @param fieldMapper 可选的字段映射器
 * @returns LoaderResult
 */
export async function parseExcel(filePath: string, fieldMapper?: FieldMapper): Promise<LoaderResult> {
  const errors: LoadError[] = [];
  const reports: PathologyReport[] = [];

  try {
    const ext = extname(filePath).toLowerCase();
    if (ext !== '.xlsx' && ext !== '.xls') {
      return {
        reports: [],
        errors: [{
          row: 0,
          message: `不支持的 Excel 文件格式: ${ext}，仅支持 .xlsx 和 .xls`,
        }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    const workbook = XLSX.readFile(filePath);

    // 获取第一个工作表
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) {
      return {
        reports: [],
        errors: [{ row: 0, message: 'Excel 文件不包含任何工作表' }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    const worksheet = workbook.Sheets[sheetName];

    // 转换为 JSON（表头作为键）
    const rawData = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });

    if (rawData.length === 0) {
      return {
        reports: [],
        errors: [{ row: 0, message: 'Excel 工作表为空或不包含有效数据' }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    // 建立字段映射
    const headers = Object.keys(rawData[0]);
    const fieldMapping = new Map<string, keyof PathologyReport>();

    for (const header of headers) {
      const normalized = normalizeFieldName(header, fieldMapper);
      if (normalized) {
        fieldMapping.set(header, normalized);
      }
    }

    // 验证必要的字段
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
        message: `Excel 缺少必要字段: ${missingFields.join(', ')}，请检查列名或使用 --mapping 参数指定字段映射`,
      });
    }

    // 解析每一行数据
    for (let i = 0; i < rawData.length; i++) {
      const row = rawData[i];
      const rowNumber = i + 2; // Excel 行号从 2 开始（1 是表头）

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
      total: rawData.length,
      success: reports.length,
      failed: rawData.length - reports.length,
    };

    return { reports, errors, summary };
  } catch (err) {
    return {
      reports: [],
      errors: [{
        row: 0,
        message: `读取 Excel 文件失败: ${err instanceof Error ? err.message : String(err)}`,
      }],
      summary: { total: 0, success: 0, failed: 0 },
    };
  }
}

export default parseExcel;