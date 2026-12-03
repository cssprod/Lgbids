import type { RawTender } from "../types";

export interface SourceConfig {
  key: string;
  name: string;
  kind: string;
  url: string;
  buyers: string[];
}

export interface ConnectorResult {
  items: RawTender[];
  status: "ok" | "empty" | "blocked" | "error";
  message: string;
}

export type Connector = (source: SourceConfig, now: Date) => Promise<ConnectorResult>;
