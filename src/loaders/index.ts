/**
 * 数据加载器统一导出
 * 根据文件扩展名自动选择解析器
 */

import { extname } from 'path';
import { parseCSV } from './csv-loader.js';
import { parseExcel } from './excel-loader.js';
import { parseJSON } from './json-loader.js';
import type { LoaderResult } from '../types/index.js';
import type { FieldMapper } from '../config/field-mapper.js';

export { parseCSV } from './csv-loader.js';
export { parseExcel } from './excel-loader.js';
export { parseJSON } from './json-loader.js';

/**
 * 根据文件扩展名自动选择解析器
 * @param filePath 文件路径
 * @returns LoaderResult
 */
export async function loadReports(filePath: string): Promise<LoaderResult> {
  const ext = extname(filePath).toLowerCase();

  switch (ext) {
    case '.csv':
      return parseCSV(filePath);

    case '.xlsx':
    case '.xls':
      return parseExcel(filePath);

    case '.json':
      return parseJSON(filePath);

    default:
      return {
        reports: [],
        errors: [{
          row: 0,
          message: `不支持的文件格式: ${ext}，支持的格式: .csv, .xlsx, .xls, .json`,
        }],
        summary: { total: 0, success: 0, failed: 0 },
      };
  }
}

/**
 * 根据文件扩展名自动选择解析器（支持自定义字段映射）
 * @param filePath 文件路径
 * @param fieldMapper 字段映射器（可选）
 * @returns LoaderResult
 */
export async function loadReportsWithMapping(
  filePath: string,
  fieldMapper?: FieldMapper
): Promise<LoaderResult> {
  const ext = extname(filePath).toLowerCase();

  switch (ext) {
    case '.csv':
      return parseCSV(filePath, fieldMapper);

    case '.xlsx':
    case '.xls':
      return parseExcel(filePath, fieldMapper);

    case '.json':
      return parseJSON(filePath, fieldMapper);

    default:
      return {
        reports: [],
        errors: [{
          row: 0,
          message: `不支持的文件格式: ${ext}，支持的格式: .csv, .xlsx, .xls, .json`,
        }],
        summary: { total: 0, success: 0, failed: 0 },
      };
  }
}

export default loadReports;