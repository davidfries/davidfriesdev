export interface PersonProfile {
  name: string;
  preferredName: string;
  handle: string;
  title: string;
  location: string;
  coordinates: string;
  elevationNote: string;
  baseUrl: string;
  language: string;
  email: string;
  github: string;
  linkedin: string;
  consultingUrl: string;
  consultingName: string;
  resumePath: string;
  heroImage: string;
  portraitImage: string;
  tagline: string;
  subtitle: string;
  description: string;
  bio: string[];
}

export interface StatMetric {
  label: string;
  value: string;
  detail: string;
}

export interface DisciplineItem {
  id: string;
  label: string;
  shortLabel: string;
  score: number;
  summary: string;
  tags: string[];
}

export interface ExperienceItem {
  id: string;
  job: string;
  company: string;
  companyUrl: string;
  date: string;
  startYear: number;
  startMonth: number;
  endYear: number | null;
  endMonth: number | null;
  headlineMetric: string;
  summary: string;
  disciplines: string[];
  highlights: string[];
  stack: string[];
}

export type AwsPlaneId = "edge" | "vpc-compute" | "data" | "platform" | "observability";

export type AwsZoneId =
  | "global"
  | "public-a"
  | "public-b"
  | "app-a"
  | "app-b"
  | "data-a"
  | "data-b"
  | "control"
  | "obs";

export type AwsFlowMode = "normal" | "burst" | "deploy" | "failover";

export interface AwsNode {
  id: string;
  name: string;
  shortLabel: string;
  service: string;
  plane: AwsPlaneId;
  zone: AwsZoneId;
  cidrOrScope: string;
  x: number;
  y: number;
  w: number;
  h: number;
  summary: string;
  iamAndNet: string;
  scalingAndFailover: string;
  metrics: string[];
  iacSnippet: string;
  azAffected?: "a" | "b";
}

export interface AwsLink {
  id: string;
  from: string;
  to: string;
  protocol: string;
  label: string;
  planes: AwsPlaneId[];
  flowModes: AwsFlowMode[];
  dashed?: boolean;
  azAffected?: "a" | "b";
}

export interface AwsBlueprintSpec {
  title: string;
  subtitle: string;
  region: string;
  vpcCidr: string;
  azLabels: [string, string];
  summary: string;
  nodes: AwsNode[];
  links: AwsLink[];
}

export interface ProjectItem {
  id: string;
  name: string;
  role: string;
  status: string;
  featured?: boolean;
  category?: string;
  tagline?: string;
  summary: string;
  description: string;
  philosophy?: string;
  architecture?: string;
  metrics?: string[];
  repoUrl?: string;
  repoLabel?: string;
  liveUrl?: string;
  liveLabel?: string;
  secondaryUrl?: string;
  secondaryLabel?: string;
  badges: string[];
  highlights: string[];
}

export interface CertificationItem {
  name: string;
  issuer: string;
  date: string;
  code: string;
}

export interface EducationItem {
  degree: string;
  concentration?: string;
  school: string;
  date?: string;
}

export interface AchievementItem {
  title: string;
  detail: string;
}

export interface TechGroup {
  category: string;
  items: string[];
}
