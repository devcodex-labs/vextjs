import type { AnalysisDomain } from "../tooling/diagnostics/contracts.js";

/** 知识、配方和能力共用静态 domain 词表；不通过标题关键词猜测归属。 */
const CATALOG_DOMAINS: Record<string, AnalysisDomain[]> = {
  R01: ["structure"],
  R02: ["runtime", "testing"],
  R03: ["structure"],
  R04: ["structure"],
  R05: ["structure"],
  R06: ["docs", "dependencies"],
  "WF-01": ["structure"],
  "WF-02": ["testing", "runtime"],
  "WF-03": ["testing"],
  "WF-04": ["testing", "runtime"],
  "RCP-01": ["routes"],
  "RCP-02": ["routes", "services"],
  "RCP-03": ["frontend", "routes"],
  "RCP-04": ["frontend", "routes"],
  "RCP-05": ["services"],
  "RCP-06": ["models"],
  "RCP-07": ["middlewares"],
  "RCP-08": ["plugins"],
  "RCP-09": ["i18n"],
  "RCP-10": ["testing"],
  "RCP-11": ["structure"],
  "RCP-12": ["structure"],
  "RCP-13": ["frontend"],
  "RCP-14": ["frontend"],
  "RCP-15": ["routes", "jobs"],
  "RCP-16": ["structure", "testing"],
  "RCP-17": ["jobs"],
  K01: ["dependencies", "routes", "i18n", "jobs"],
  K02: ["dependencies", "configuration", "routes"],
  K03: ["dependencies", "configuration", "middlewares"],
  K04: ["dependencies", "testing", "runtime"],
  K05: ["dependencies", "models"],
  K06: ["dependencies", "configuration"],
  K07: ["dependencies", "jobs"],
  K08: ["dependencies", "configuration", "jobs"],
  K09: ["dependencies", "configuration"],
  K10: ["dependencies", "frontend"],
  K11: ["dependencies", "testing"],
  K12: ["dependencies", "frontend"],
};

export function catalogDomains(id: string): AnalysisDomain[] {
  return CATALOG_DOMAINS[id] ?? [];
}
