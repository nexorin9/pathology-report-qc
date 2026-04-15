/**
 * 字段映射配置器
 * 支持用户通过 JSON 配置文件自定义 CSV/Excel 列名到 PathologyReport 字段的映射关系
 * 解决不同医院字段名差异问题
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { PathologyReport } from '../types/index.js';

/**
 * 字段映射配置
 * key: CSV/Excel 列名（原始列名）
 * value: PathologyReport 标准字段名
 */
export interface FieldMapping {
  [csvHeader: string]: keyof PathologyReport;
}

/**
 * 字段映射器配置
 */
export interface FieldMapperConfig {
  /** 字段映射关系 */
  mapping: FieldMapping;
  /** 是否严格模式（未映射的列是否报错） */
  strict?: boolean;
}

/**
 * 标准字段列表
 */
export const STANDARD_FIELDS: (keyof PathologyReport)[] = [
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
 * 默认内置字段名变体（来自 csv-loader.ts）
 */
const DEFAULT_FIELD_VARIANTS: Record<string, keyof PathologyReport> = {
  // id
  '报告编号': 'id',
  '报告ID': 'id',
  '编号': 'id',
  '病理号': 'id',
  '病理编号': 'id',
  'report_id': 'id',
  'id': 'id',
  // patientId
  '患者ID': 'patientId',
  '患者编号': 'patientId',
  'patient_id': 'patientId',
  'patientid': 'patientId',
  // reportDate
  '报告日期': 'reportDate',
  '日期': 'reportDate',
  'report_date': 'reportDate',
  // grossDescription
  '肉眼描述': 'grossDescription',
  '大体描述': 'grossDescription',
  '肉眼所见': 'grossDescription',
  '大体观察': 'grossDescription',
  'gross_description': 'grossDescription',
  'gross': 'grossDescription',
  // microscopicDescription
  '镜下描述': 'microscopicDescription',
  '显微镜描述': 'microscopicDescription',
  '镜下所见': 'microscopicDescription',
  'microscopic_description': 'microscopicDescription',
  'micro': 'microscopicDescription',
  // diagnosisConclusion
  '诊断结论': 'diagnosisConclusion',
  '诊断': 'diagnosisConclusion',
  '病理诊断': 'diagnosisConclusion',
  'diagnosis_conclusion': 'diagnosisConclusion',
  'diagnosis': 'diagnosisConclusion',
  // specimenType
  '标本类型': 'specimenType',
  '标本': 'specimenType',
  'specimen_type': 'specimenType',
  'specimen': 'specimenType',
  // reportingPathologist
  '报告医师': 'reportingPathologist',
  '病理医师': 'reportingPathologist',
  '医师': 'reportingPathologist',
  'doctor': 'reportingPathologist',
  'reporting_pathologist': 'reportingPathologist',
};

/**
 * 字段映射器类
 */
export class FieldMapper {
  private mapping: Map<string, keyof PathologyReport>;
  private strict: boolean;

  /**
   * 创建字段映射器
   * @param config 映射配置
   */
  constructor(config?: FieldMapperConfig) {
    this.mapping = new Map();
    this.strict = config?.strict ?? false;

    if (config?.mapping) {
      for (const [csvHeader, field] of Object.entries(config.mapping)) {
        this.mapping.set(csvHeader, field);
      }
    }
  }

  /**
   * 从 JSON 文件加载字段映射配置
   * @param filePath JSON 配置文件路径
   * @returns FieldMapper 实例
   */
  static loadFromFile(filePath: string): FieldMapper {
    const content = readFileSync(resolve(filePath), 'utf-8');
    const config = JSON.parse(content) as FieldMapperConfig;
    return new FieldMapper(config);
  }

  /**
   * 获取字段映射
   * @returns 映射 Map
   */
  getMapping(): Map<string, keyof PathologyReport> {
    return this.mapping;
  }

  /**
   * 查找标准字段名
   * 优先使用用户自定义映射，其次使用内置变体映射
   * @param header 原始列名
   * @returns 标准字段名或 null
   */
  resolveField(header: string): keyof PathologyReport | null {
    const trimmed = header.trim();

    // 1. 优先查找用户自定义映射
    if (this.mapping.has(trimmed)) {
      return this.mapping.get(trimmed)!;
    }

    // 2. 其次查找内置变体映射
    return DEFAULT_FIELD_VARIANTS[trimmed] || null;
  }

  /**
   * 添加自定义映射
   * @param csvHeader 原始列名
   * @param field 标准字段名
   */
  setMapping(csvHeader: string, field: keyof PathologyReport): void {
    this.mapping.set(csvHeader, field);
  }

  /**
   * 获取未映射的列名
   * @param headers 全部列名
   * @returns 未映射的列名列表
   */
  getUnmappedFields(headers: string[]): string[] {
    const unmapped: string[] = [];
    for (const header of headers) {
      if (!this.resolveField(header)) {
        unmapped.push(header);
      }
    }
    return unmapped;
  }

  /**
   * 获取已映射的标准字段列表
   * @param headers 全部列名
   * @returns 已映射的标准字段
   */
  getMappedFields(headers: string[]): Set<keyof PathologyReport> {
    const mapped = new Set<keyof PathologyReport>();
    for (const header of headers) {
      const field = this.resolveField(header);
      if (field) {
        mapped.add(field);
      }
    }
    return mapped;
  }

  /**
   * 检查是否缺少必要字段
   * @param headers 全部列名
   * @returns 缺少的必要字段列表
   */
  getMissingRequiredFields(headers: string[]): (keyof PathologyReport)[] {
    const mapped = this.getMappedFields(headers);
    const missing: (keyof PathologyReport)[] = [];
    const required: (keyof PathologyReport)[] = ['id', 'reportDate'];

    for (const field of required) {
      if (!mapped.has(field)) {
        missing.push(field);
      }
    }
    return missing;
  }

  /**
   * 导出当前映射配置为 JSON 对象
   * @returns FieldMapperConfig
   */
  toConfig(): FieldMapperConfig {
    const mapping: FieldMapping = {};
    for (const [csvHeader, field] of this.mapping.entries()) {
      mapping[csvHeader] = field;
    }
    return { mapping, strict: this.strict };
  }

  /**
   * 获取内置字段变体（用于生成示例配置）
   * @returns 内置字段变体映射
   */
  static getDefaultVariants(): Record<string, keyof PathologyReport> {
    return { ...DEFAULT_FIELD_VARIANTS };
  }
}

export default FieldMapper;
