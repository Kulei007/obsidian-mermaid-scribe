export interface DiagramTemplate {
  id: string;
  label: string;
  zhLabel: string;
  header: string;
  body: string;
}

export const DIAGRAM_TEMPLATES: DiagramTemplate[] = [
  {
    id: "flowchart",
    label: "Flowchart",
    zhLabel: "流程图",
    header: "flowchart TD",
    body: "  A[Start] --> B{Decision}\n  B -->|Yes| C[Do something]\n  B -->|No| D[Do something else]\n  C --> E[End]\n  D --> E",
  },
  {
    id: "sequence",
    label: "Sequence Diagram",
    zhLabel: "时序图",
    header: "sequenceDiagram",
    body: "  participant A as Alice\n  participant B as Bob\n  A->>B: Hello Bob\n  B-->>A: Hi Alice",
  },
  {
    id: "class",
    label: "Class Diagram",
    zhLabel: "类图",
    header: "classDiagram",
    body: "  class Animal {\n    +String name\n    +makeSound()\n  }\n  Animal <|-- Dog",
  },
  {
    id: "state",
    label: "State Diagram",
    zhLabel: "状态图",
    header: "stateDiagram-v2",
    body: "  [*] --> Idle\n  Idle --> Running: start\n  Running --> Idle: stop\n  Running --> [*]",
  },
  {
    id: "er",
    label: "ER Diagram",
    zhLabel: "ER 图",
    header: "erDiagram",
    body: "  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE_ITEM : contains",
  },
  {
    id: "gantt",
    label: "Gantt Chart",
    zhLabel: "甘特图",
    header: "gantt",
    body: "  title Project Plan\n  dateFormat YYYY-MM-DD\n  section Phase 1\n  Task A :a1, 2026-01-01, 30d\n  Task B :after a1, 20d",
  },
  {
    id: "pie",
    label: "Pie Chart",
    zhLabel: "饼图",
    header: "pie title Distribution",
    body: '  "A" : 40\n  "B" : 35\n  "C" : 25',
  },
  {
    id: "mindmap",
    label: "Mindmap",
    zhLabel: "思维导图",
    header: "mindmap",
    body: "  root((Root))\n    Branch A\n      Leaf 1\n    Branch B\n      Leaf 2",
  },
  {
    id: "timeline",
    label: "Timeline",
    zhLabel: "时间线",
    header: "timeline",
    body: "  title History\n  2024 : Event A\n  2025 : Event B",
  },
  {
    id: "gitgraph",
    label: "Git Graph",
    zhLabel: "Git 图",
    header: "gitGraph",
    body: "  commit\n  branch develop\n  checkout develop\n  commit\n  checkout main\n  merge develop",
  },
  {
    id: "journey",
    label: "User Journey",
    zhLabel: "用户旅程",
    header: "journey",
    body: "  title User Journey\n  section Onboarding\n    Sign up: 5: User\n    Verify email: 3: User",
  },
  {
    id: "quadrant",
    label: "Quadrant Chart",
    zhLabel: "四象限图",
    header: "quadrantChart",
    body: '  title Reach vs Impact\n  x-axis Low Reach --> High Reach\n  y-axis Low Impact --> High Impact\n  quadrant-1 Do now\n  quadrant-2 Plan\n  quadrant-3 Skip\n  quadrant-4 Delegate\n  "Idea A": [0.7, 0.8]',
  },
  {
    id: "xychart",
    label: "XY Chart",
    zhLabel: "XY 图",
    header: "xychart-beta",
    body: '  title "Sales"\n  x-axis [jan, feb, mar]\n  y-axis "Revenue" 0 --> 100\n  bar [10, 20, 30]',
  },
  {
    id: "block",
    label: "Block Diagram",
    zhLabel: "块图",
    header: "block-beta",
    body: '  columns 3\n  a["A"] b["B"] c["C"]',
  },
  {
    id: "architecture",
    label: "Architecture Diagram",
    zhLabel: "架构图",
    header: "architecture-beta",
    body: "  group api(cloud)[API]\n  service db(database)[Database] in api\n  service server(server)[Server] in api\n  db:L -- R:server",
  },
  {
    id: "radar",
    label: "Radar Chart",
    zhLabel: "雷达图",
    header: "radar-beta",
    body: '  axis a["A"], b["B"], c["C"]\n  curve c1["Series 1"]{3, 4, 5}',
  },
  {
    id: "sankey",
    label: "Sankey Diagram",
    zhLabel: "桑基图",
    header: "sankey-beta",
    body: "  A,B,10\n  B,C,20",
  },
  {
    id: "treemap",
    label: "Treemap",
    zhLabel: "矩形树图",
    header: "treemap-beta",
    body: '  "Root"\n  "Branch A": 10\n  "Branch B": 20',
  },
];

export function buildMermaidBlock(template: DiagramTemplate): string {
  return ["```mermaid", template.header, template.body, "```"].join("\n");
}

export function findTemplateByHeader(line: string): DiagramTemplate | undefined {
  const normalized = line.trim().toLowerCase();
  if (!normalized) return undefined;

  const first = normalized.split(/\s+/)[0];
  const aliases: Record<string, string> = {
    graph: "flowchart",
    statediagram: "state",
    "statediagram-v2": "state",
  };
  const targetId = aliases[first] ?? first;

  return DIAGRAM_TEMPLATES.find((template) => {
    const headerFirst = template.header.toLowerCase().split(/\s+/)[0];
    return template.id === targetId || headerFirst === first;
  });
}
