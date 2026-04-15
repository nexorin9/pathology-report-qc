# 病理报告AI辅助质检系统

病理报告「肉眼所见→镜下所见→诊断结论」三段式一致性规则校验工具，辅助病理科主任进行质控。

## 核心功能

- **一致性规则引擎**：内置5条核心规则，检测逻辑矛盾
  - R1：肉眼排异性组织矛盾（镜下/诊断不应包含肉眼明确排除的组织）
  - R2：镜下与诊断结论矛盾
  - R3：标本类型与诊断不匹配
  - R4：诊断与肉眼部位矛盾
  - R5：时间序矛盾（同患者多次报告）

- **多格式数据加载**：支持 CSV、Excel、JSON 格式的病理报告批量导入
- **HTML 可视化报告**：概览统计、规则分布图表、矛盾明细表格、时间线视图
- **CSV 可疑清单导出**：可导入医院内部系统进一步处理
- **CLI 交互工具**：validate / check / list / test 四个命令

## 技术栈

- **语言**：TypeScript (Node.js ES2022)
- **数据解析**：csv-parse、xlsx
- **CLI**：commander.js
- **报告生成**：内联 SVG（无外部图表依赖）

## 目录结构

```
pathology-report-qc/
├── src/
│   ├── cli/           # CLI 入口
│   ├── engine/        # 规则引擎
│   ├── loaders/       # 数据加载器（CSV/Excel/JSON）
│   ├── reports/       # 报告生成器
│   ├── rules/         # 内置规则集
│   ├── types/         # TypeScript 类型定义
│   ├── config/        # 配置和字段映射
│   ├── utils/         # 工具模块
│   └── i18n/          # 国际化
├── data/              # 样本数据
├── templates/         # HTML 模板
├── rules/             # 自定义规则集
├── dist/              # 编译输出
└── README.md
```

## 安装使用

### 环境要求

- Node.js >= 18.0.0
- npm >= 9.0.0

### 安装步骤

```bash
# 克隆项目
git clone <repo-url>
cd pathology-report-qc

# 安装依赖
npm install

# 编译 TypeScript
npm run build
```

### CLI 命令

```bash
# 批量验证（生成 HTML + CSV）
node dist/cli/index.js validate --input data/sample-reports.csv --output output/ --format both

# 快速检查单个报告
node dist/cli/index.js check <报告ID> --input data/sample-reports.csv

# 列出所有可用规则
node dist/cli/index.js list

# 批量测试规则效果
node dist/cli/index.js test --rules rules/built-in-rules.json --input data/sample-reports.csv
```

### 输入数据格式

CSV/Excel/JSON 文件须包含以下字段（支持中文列名自动识别）：

| 字段名 | 说明 |
|--------|------|
| 报告编号 | 唯一标识 |
| 患者ID | 患者唯一标识 |
| 报告日期 | YYYY-MM-DD 格式 |
| 肉眼描述 | 肉眼所见描述 |
| 镜下描述 | 镜下所见描述 |
| 诊断结论 | 最终诊断 |
| 标本类型 | 如：胃黏膜、结肠息肉 |
| 报告医师 | 报告医生姓名 |

### 自定义规则

支持通过 `--rules` 参数加载自定义规则 JSON 文件：

```bash
node dist/cli/index.js validate --input data/sample-reports.csv --rules rules/my-rules.json
```

规则 JSON 格式示例：

```json
{
  "rules": [
    {
      "id": "R6",
      "name": "肿瘤切缘矛盾",
      "description": "根治性切除不应出现切缘阳性",
      "type": "contradiction",
      "condition": {
        "grossContains": ["根治性切除"],
        "diagnosisContains": ["切缘阳性"]
      },
      "severity": "critical"
    }
  ]
}
```

### 自定义规则 JSON Schema

完整规则配置文件遵循以下 JSON Schema：

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "病理报告质检规则集",
  "description": "病理报告AI辅助质检系统的规则配置文件",
  "type": "object",
  "required": ["rules"],
  "properties": {
    "rules": {
      "type": "array",
      "description": "规则数组，每条规则定义一种一致性校验逻辑",
      "items": {
        "type": "object",
        "required": ["id", "name", "type", "condition", "severity"],
        "properties": {
          "id": {
            "type": "string",
            "description": "规则唯一标识，建议格式：R+数字，如 R6、R101",
            "pattern": "^R\\d+$"
          },
          "name": {
            "type": "string",
            "description": "规则中文名称，如「肿瘤切缘矛盾」"
          },
          "description": {
            "type": "string",
            "description": "规则详细描述，说明该规则检测的问题"
          },
          "type": {
            "type": "string",
            "description": "规则类型",
            "enum": ["contradiction", "excludes", "contains", "timeline"]
          },
          "condition": {
            "type": "object",
            "description": "规则触发条件",
            "properties": {
              "grossContains": {
                "type": "array",
                "description": "肉眼描述应包含的关键词列表（与 diagnosisContains 配合检测矛盾）",
                "items": { "type": "string" },
                "default": []
              },
              "grossExcludes": {
                "type": "array",
                "description": "肉眼描述中排除的关键词列表（如【未见胃】）",
                "items": { "type": "string" },
                "default": []
              },
              "microContains": {
                "type": "array",
                "description": "镜下描述应包含的关键词",
                "items": { "type": "string" },
                "default": []
              },
              "diagnosisContains": {
                "type": "array",
                "description": "诊断结论应包含的关键词",
                "items": { "type": "string" },
                "default": []
              },
              "diagnosisExcludes": {
                "type": "array",
                "description": "诊断结论中排除的关键词",
                "items": { "type": "string" },
                "default": []
              },
              "specimenTypes": {
                "type": "array",
                "description": "适用的标本类型列表，为空表示所有标本类型",
                "items": { "type": "string" },
                "default": []
              },
              "targetFields": {
                "type": "array",
                "description": "矛盾检测的目标字段组合",
                "items": {
                  "type": "string",
                  "enum": ["gross", "micro", "diagnosis", "specimen"]
                },
                "default": ["gross", "diagnosis"]
              }
            }
          },
          "severity": {
            "type": "string",
            "description": "违规严重度等级",
            "enum": ["critical", "warning", "info"],
            "default": "warning"
          },
          "enabled": {
            "type": "boolean",
            "description": "规则是否启用",
            "default": true
          }
        }
      }
    }
  }
}
```

**规则类型说明**：

| 类型 | 说明 | 典型应用场景 |
|------|------|-------------|
| `contradiction` | 矛盾检测：两个字段内容存在逻辑冲突 | 根治性切除 vs 切缘阳性 |
| `excludes` | 排除检测：某字段排除了A但另一字段包含A | 肉眼未见胃 vs 镜下见胃组织 |
| `contains` | 包含检测：某字段提及的内容应在另一字段中出现 | 诊断提及胃窦 vs 肉眼未描述 |
| `timeline` | 时间序检测：同一患者多次报告的诊断演变检测 | 恶性→良性等异常演变 |

**字段组合说明**：

| 字段组合 | 说明 |
|----------|------|
| `gross + diagnosis` | 肉眼描述 vs 诊断结论 |
| `micro + diagnosis` | 镜下描述 vs 诊断结论 |
| `specimen + diagnosis` | 标本类型 vs 诊断结论 |
| `gross + micro` | 肉眼 vs 镜下 |

### 字段映射配置

不同医院导出的 CSV/Excel 文件可能使用不同的列名。系统内置了常见列名变体自动识别，但也支持通过 `--mapping` 参数指定自定义字段映射文件：

```bash
# 使用自定义字段映射
node dist/cli/index.js validate --input data/hospital-data.csv --mapping config/field-mapping.json
```

字段映射配置文件格式示例（`config/field-mapping.example.json`）：

```json
{
  "mapping": {
    "病理号": "id",
    "患者ID": "patientId",
    "报告日期": "reportDate",
    "大体所见": "grossDescription",
    "显微镜所见": "microscopicDescription",
    "病理诊断": "diagnosisConclusion",
    "标本类型": "specimenType",
    "报告医师": "reportingPathologist"
  },
  "strict": false
}
```

可用标准字段名：
- `id` - 报告编号
- `patientId` - 患者ID
- `reportDate` - 报告日期
- `grossDescription` - 肉眼描述
- `microscopicDescription` - 镜下描述
- `diagnosisConclusion` - 诊断结论
- `specimenType` - 标本类型
- `reportingPathologist` - 报告医师

## 输出说明

### HTML 报告

- **概览卡片**：总报告数、通过率、可疑报告数、关键矛盾数
- **规则分布图**：各规则触发次数柱状图
- **矛盾明细表**：可排序/筛选，展示矛盾详情和建议处理方式
- **时间线视图**：同患者多报告按时间轴排列
- **多语言支持**：支持中文（默认）和英文，可通过 `--lang` 参数指定

### CSV 可疑清单

包含：报告ID、患者ID、规则ID、规则名称、严重度、矛盾详情、建议处理方式

### 多语言报告

```bash
# 生成中文报告（默认）
node dist/cli/index.js validate --input data/sample-reports.csv --output output/ --format html --lang zh

# 生成英文报告
node dist/cli/index.js validate --input data/sample-reports.csv --output output/ --format html --lang en
```

HTML 报告也支持 URL 参数切换语言：`report.html?lang=en`

## 应用场景

- 病理科月度质控：批量导入本月报告，生成质控报告提交科主任/医务处
- 科室自查：医生提交报告前快速检查，发现明显逻辑矛盾
- 教学培训：识别典型矛盾样例，用于住院医师规范化培训

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |