/**
 * 验证规则数据模型
 * 支持三种规则类型：包含、排除、矛盾检测
 */

export type Severity = 'info' | 'warning' | 'critical';
export type RuleType = 'contains' | 'excludes' | 'contradiction';

/**
 * 规则条件定义
 * condition 描述了规则的核心逻辑
 */
export interface RuleCondition {
  /** 规则类型 */
  type: RuleType;
  /** 排除词列表（如：肉眼描述中排除的词但镜下/诊断中出现了） */
  excludeTerms?: string[];
  /** 应包含的词列表 */
  includeTerms?: string[];
  /** 目标字段组合，用于矛盾检测（需要2个字段）或规则应用的字段（1个或多个） */
  targetFields?: string[];
  /** 矛盾词对列表（用于精确矛盾检测） */
  contradictionPairs?: Array<{
    term1: string;
    term2: string;
    field: string;
  }>;
  /** N分期词项映射（用于淋巴结数目与N分期矛盾检测） */
  nStagingTerms?: Record<string, string[]>;
}

/**
 * 验证规则定义
 */
export interface ValidationRule {
  /** 规则唯一标识 */
  ruleId: string;
  /** 规则名称 */
  name: string;
  /** 规则描述 */
  description: string;
  /** 规则类型 */
  type: RuleType;
  /** 规则条件 */
  condition: RuleCondition;
  /** 严重度 */
  severity: Severity;
  /** 是否启用 */
  enabled: boolean;
  /** 规则分组（如：oncology, general） */
  group?: string;
}

/**
 * 规则违规记录
 */
export interface RuleViolation {
  /** 规则ID */
  ruleId: string;
  /** 报告ID */
  reportId: string;
  /** 患者ID */
  patientId: string;
  /** 严重度 */
  severity: Severity;
  /** 违规详情 */
  details: ViolationDetail;
  /** 建议处理方式 */
  suggestion?: string;
}

export interface ViolationDetail {
  /** 冲突类型描述 */
  conflictType: string;
  /** 涉及字段 */
  involvedFields: string[];
  /** 字段内容（原始值） */
  fieldContents: Record<string, string>;
  /** 矛盾描述 */
  description: string;
}

/**
 * 验证结果汇总
 */
export interface ValidationResult {
  /** 规则ID */
  ruleId: string;
  /** 报告ID */
  reportId: string;
  /** 患者ID */
  patientId: string;
  /** 严重度 */
  severity: Severity;
  /** 详细信息 */
  details: string;
  /** 可疑字段内容 */
  suspiciousFields?: Record<string, string>;
}
