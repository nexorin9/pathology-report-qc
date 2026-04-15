/**
 * JSON 格式病理报告解析器
 * 支持 JSON 数组格式的病理报告数据
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { PathologyReport, LoaderResult, LoadError, LoadSummary } from '../types/index.js';
import type { FieldMapper } from '../config/field-mapper.js';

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
 * 规范化日期格式
 */
function normalizeDate(dateStr: string): string {
  if (!dateStr) return '';
  const trimmed = String(dateStr).trim();
  if (!trimmed) return '';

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
 * 解析 JSON 文件
 * @param filePath JSON 文件路径
 * @param fieldMapper 可选的字段映射器（用于处理字段名不同的情况）
 * @returns LoaderResult
 */
export async function parseJSON(filePath: string, fieldMapper?: FieldMapper): Promise<LoaderResult> {
  const errors: LoadError[] = [];
  const reports: PathologyReport[] = [];

  try {
    const fileContent = readFileSync(resolve(filePath), 'utf-8');
    let data: unknown;

    try {
      data = JSON.parse(fileContent);
    } catch (parseErr) {
      return {
        reports: [],
        errors: [{
          row: 0,
          message: `JSON 解析失败: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`,
        }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    // 支持两种格式：数组或 { reports: [] } 对象包装
    let jsonArray: unknown[];

    if (Array.isArray(data)) {
      jsonArray = data;
    } else if (typeof data === 'object' && data !== null) {
      const dataObj = data as Record<string, unknown>;
      if (Array.isArray(dataObj.reports)) {
        jsonArray = dataObj.reports;
      } else if (Array.isArray(dataObj.data)) {
        jsonArray = dataObj.data;
      } else if (Array.isArray(dataObj.records)) {
        jsonArray = dataObj.records;
      } else {
        return {
          reports: [],
          errors: [{
            row: 0,
            message: 'JSON 格式不正确：期望数组或包含 reports/data/records 字段的对象',
          }],
          summary: { total: 0, success: 0, failed: 0 },
        };
      }
    } else {
      return {
        reports: [],
        errors: [{
          row: 0,
          message: 'JSON 格式不正确：期望数组或对象',
        }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    if (jsonArray.length === 0) {
      return {
        reports: [],
        errors: [{ row: 0, message: 'JSON 文件为空数组' }],
        summary: { total: 0, success: 0, failed: 0 },
      };
    }

    // 创建反向映射（标准字段 -> 原始字段）
    const reverseMapping = new Map<keyof PathologyReport, string>();
    if (fieldMapper) {
      const mapping = fieldMapper.getMapping();
      for (const [original, standard] of mapping.entries()) {
        reverseMapping.set(standard, original);
      }
    }

    // 解析每一项
    for (let i = 0; i < jsonArray.length; i++) {
      const item = jsonArray[i];
      const rowNumber = i + 1;

      try {
        if (typeof item !== 'object' || item === null) {
          errors.push({
            row: rowNumber,
            message: `第 ${rowNumber} 项不是有效的对象`,
            rawData: JSON.stringify(item).substring(0, 200),
          });
          continue;
        }

        const itemObj = item as Record<string, unknown>;

        // 获取字段值的辅助函数（考虑映射）
        const getFieldValue = (standardField: keyof PathologyReport, fallback: string): string => {
          // 优先使用映射后的字段名
          const mappedKey = reverseMapping.get(standardField);
          if (mappedKey && itemObj[mappedKey] !== undefined) {
            const value = itemObj[mappedKey];
            return standardField === 'reportDate' ? normalizeDate(String(value)) : String(value).trim();
          }
          // 其次使用标准字段名
          if (itemObj[standardField] !== undefined) {
            const value = itemObj[standardField];
            return standardField === 'reportDate' ? normalizeDate(String(value)) : String(value).trim();
          }
          return fallback;
        };

        // 构建 Partial<PathologyReport>
        const partialReport: Partial<PathologyReport> = {
          id: getFieldValue('id', ''),
          patientId: getFieldValue('patientId', ''),
          reportDate: getFieldValue('reportDate', ''),
          grossDescription: getFieldValue('grossDescription', ''),
          microscopicDescription: getFieldValue('microscopicDescription', ''),
          diagnosisConclusion: getFieldValue('diagnosisConclusion', ''),
          specimenType: getFieldValue('specimenType', ''),
          reportingPathologist: getFieldValue('reportingPathologist', ''),
        };

        // 收集额外字段
        const extra: Record<string, string> = {};
        const knownFields = ['id', 'patientId', 'reportDate', 'grossDescription',
          'microscopicDescription', 'diagnosisConclusion', 'specimenType',
          'reportingPathologist'];
        for (const [key, value] of Object.entries(itemObj)) {
          if (!knownFields.includes(key) && value !== undefined && value !== null) {
            extra[key] = String(value).trim();
          }
        }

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
          message: `解析第 ${rowNumber} 项失败: ${err instanceof Error ? err.message : String(err)}`,
          rawData: JSON.stringify(item).substring(0, 200),
        });
      }
    }

    const summary: LoadSummary = {
      total: jsonArray.length,
      success: reports.length,
      failed: jsonArray.length - reports.length,
    };

    return { reports, errors, summary };
  } catch (err) {
    return {
      reports: [],
      errors: [{
        row: 0,
        message: `读取 JSON 文件失败: ${err instanceof Error ? err.message : String(err)}`,
      }],
      summary: { total: 0, success: 0, failed: 0 },
    };
  }
}

export default parseJSON;