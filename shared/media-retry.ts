export interface MediaRetry {
  state: 'partial' | 'changed' | 'lookup' | 'retry' | 'expired' | 'check';
  version: string;
  total: number;
  remaining: number;
}

export interface MediaChoice {
  version: string;
  action: 'fill' | 'all' | 'recover';
}
