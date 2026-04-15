/**
 * 内置一致性规则集
 * 病理报告「肉眼所见→镜下所见→诊断结论」三段式结构校验
 *
 * R1: 肉眼排异性组织矛盾
 * R2: 镜下与诊断结论矛盾
 * R3: 标本类型与诊断不匹配
 * R4: 诊断与肉眼部位矛盾
 * R5: 时间序矛盾（同患者多次报告）
 */

import type { ValidationRule } from '../types/validation-rule.js';

/**
 * 内置规则集
 * 可被规则引擎直接加载使用
 */
export const builtInRules: ValidationRule[] = [
  // ==================== R1: 肉眼排异性组织矛盾 ====================
  // 规则描述：肉眼描述中排除了某组织（如"未见XX"），但镜下描述或诊断结论中出现了该组织
  {
    ruleId: 'R1',
    name: '肉眼排异性组织矛盾',
    description: '肉眼描述中排除了某组织（如"未见胃"），但镜下描述或诊断结论中出现了该组织，提示逻辑矛盾',
    type: 'excludes',
    severity: 'critical',
    enabled: true,
    group: 'general',
    condition: {
      type: 'excludes',
      excludeTerms: [
        '胃', '肠', '肝', '肺', '乳腺', '甲状腺', '前列腺', '子宫', '卵巢',
        '淋巴结', '脂肪', '肌肉', '神经', '血管', '皮肤', '黏膜', '浆膜',
        '阑尾', '胆囊', '胰腺', '脾脏', '肾脏', '膀胱', '宫颈', '宫体'
      ],
      targetFields: ['grossDescription'],
    },
  },

  // ==================== R2: 镜下与诊断结论矛盾 ====================
  // 规则描述：镜下描述和诊断结论在良恶性、定性描述上存在矛盾
  {
    ruleId: 'R2',
    name: '镜下与诊断结论矛盾',
    description: '镜下描述的定性结论（如"可见异型细胞"）与最终诊断结论（如"良性肿瘤"）存在逻辑矛盾',
    type: 'contradiction',
    severity: 'critical',
    enabled: true,
    group: 'general',
    condition: {
      type: 'contradiction',
      targetFields: ['microscopicDescription', 'diagnosisConclusion'],
    },
  },

  // ==================== R3: 标本类型与诊断不匹配 ====================
  // 规则描述：标本类型与诊断结论不匹配，如胃部手术标本诊断为肺癌
  {
    ruleId: 'R3',
    name: '标本类型与诊断不匹配',
    description: '标本类型与诊断结论不匹配，提示取材或诊断错误',
    type: 'excludes',
    severity: 'critical',
    enabled: true,
    group: 'general',
    condition: {
      type: 'excludes',
      // 标本类型 → 不应出现的诊断关键词
      excludeTerms: [
        '肺癌', '肺腺癌', '肺鳞癌', '胃癌', '胃癌', '肠癌', '结直肠癌',
        '肝癌', '肝细胞癌', '乳腺癌', '甲状腺癌', '前列腺癌'
      ],
      targetFields: ['specimenType'],
    },
  },

  // ==================== R4: 诊断与肉眼部位矛盾 ====================
  // 规则描述：诊断结论中的部位信息与肉眼描述的解剖部位不一致
  {
    ruleId: 'R4',
    name: '诊断与肉眼部位矛盾',
    description: '诊断结论中提及的解剖部位（如"胃窦"）未在肉眼描述中体现，提示可能存在描述遗漏',
    type: 'contains',
    severity: 'warning',
    enabled: true,
    group: 'general',
    condition: {
      type: 'contains',
      includeTerms: ['胃窦', '胃体', '胃底', '贲门', '幽门', '回肠', '结肠', '直肠', '肝左叶', '肝右叶'],
      targetFields: ['diagnosisConclusion'],
    },
  },

  // ==================== R5: 时间序矛盾（同患者多次报告） ====================
  // 此规则需要跨报告分析，在规则引擎的 validate 方法中通过额外逻辑实现
  // 这里定义规则配置，实际的时间序检测在引擎中实现
  {
    ruleId: 'R5',
    name: '时间序矛盾',
    description: '同一患者多次报告中，后续报告的诊断结论与先前报告存在矛盾（如从恶性变为良性，或诊断升级/降级无合理说明）',
    type: 'contradiction',
    severity: 'warning',
    enabled: true,
    group: 'general',
    condition: {
      type: 'contradiction',
      targetFields: ['diagnosisConclusion', 'reportDate'],
    },
  },
];

/**
 * 获取所有内置规则
 */
export function getBuiltInRules(): ValidationRule[] {
  return builtInRules.map(rule => ({ ...rule }));
}

/**
 * 按规则ID获取规则
 */
export function getRuleById(ruleId: string): ValidationRule | undefined {
  return builtInRules.find(rule => rule.ruleId === ruleId);
}

/**
 * 按严重度筛选规则
 */
export function getRulesBySeverity(severity: 'info' | 'warning' | 'critical'): ValidationRule[] {
  return builtInRules.filter(rule => rule.severity === severity);
}

/**
 * 获取规则统计摘要
 */
export function getRulesSummary(): { total: number; critical: number; warning: number; info: number } {
  return {
    total: builtInRules.length,
    critical: builtInRules.filter(r => r.severity === 'critical').length,
    warning: builtInRules.filter(r => r.severity === 'warning').length,
    info: builtInRules.filter(r => r.severity === 'info').length,
  };
}

export default builtInRules;
