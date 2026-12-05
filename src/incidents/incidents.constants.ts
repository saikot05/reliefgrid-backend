export const INCIDENT_CATEGORIES = [
  'FLOOD',
  'CYCLONE',
  'EARTHQUAKE',
  'FIRE',
  'LANDSLIDE',
  'INFRASTRUCTURE_FAILURE',
] as const;

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_STATUSES = [
  'REPORTED',
  'VERIFIED',
  'ACTIVE',
  'RESOLVED',
  'CLOSED',
] as const;

export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const SEVERITY_LEVELS = [
  'LOW',
  'MODERATE',
  'HIGH',
  'SEVERE',
] as const;

export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];

export const INCIDENT_STATUS_TRANSITIONS: Record<
  IncidentStatus,
  readonly IncidentStatus[]
> = {
  REPORTED: ['VERIFIED'],
  VERIFIED: ['ACTIVE'],
  ACTIVE: ['RESOLVED'],
  RESOLVED: ['CLOSED'],
  CLOSED: [],
};

export const INCIDENT_SORT_FIELDS = [
  'reportedAt',
  'createdAt',
  'updatedAt',
  'severity',
  'status',
  'affectedPopulation',
  'title',
] as const;

export type IncidentSortField = (typeof INCIDENT_SORT_FIELDS)[number];
