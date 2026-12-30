import { z } from 'zod';

export const CONSTRUCTION_MILESTONES = [
  'excavation',
  'foundation',
  'basement',
  'plinth',
  'podium',
  'rcc_structure',
  'brickwork_masonry',
  'internal_plastering',
  'external_plastering',
  'electrical_plumbing',
  'lift_installation',
  'flooring_finishing',
  'external_development',
  'final_completion',
] as const;

export type ConstructionMilestoneKey = typeof CONSTRUCTION_MILESTONES[number];

export const CONSTRUCTION_MILESTONE_LABELS: Record<ConstructionMilestoneKey, string> = {
  excavation: 'Excavation',
  foundation: 'Foundation',
  basement: 'Basement',
  plinth: 'Plinth',
  podium: 'Podium',
  rcc_structure: 'RCC structure and floor slabs',
  brickwork_masonry: 'Brickwork and masonry',
  internal_plastering: 'Internal plastering',
  external_plastering: 'External plastering',
  electrical_plumbing: 'Electrical and plumbing',
  lift_installation: 'Lift installation',
  flooring_finishing: 'Flooring and finishing',
  external_development: 'External development and amenities',
  final_completion: 'Final construction completion',
};

export const CONSTRUCTION_MILESTONE_STATUSES = [
  'not_started',
  'in_progress',
  'completed',
  'not_applicable',
] as const;

export type ConstructionMilestoneStatus = typeof CONSTRUCTION_MILESTONE_STATUSES[number];

export const CONSTRUCTION_MILESTONE_STATUS_LABELS: Record<ConstructionMilestoneStatus, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  completed: 'Completed',
  not_applicable: 'Not applicable',
};

export const MAX_UPDATES_PER_TOWER = 50;
export const MAX_TOWERS_PER_PROJECT = 50;
export const MAX_PHOTOS_PER_ENTRY = 30;

/** Strip HTML tags from user-supplied construction descriptions before validation/storage. */
export function sanitizeConstructionText(value: string): string {
  return value.replace(/<[^>]*>/g, '').replace(/\u0000/g, '').trim();
}

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
    'Enter a valid date'
  );

const optionalDate = z.union([dateString, z.literal('')]);
const shortText = z.string().trim().max(160);
const descriptionText = z.string().transform(sanitizeConstructionText).pipe(z.string().max(2000));
const mediaUrl = z.string().regex(/^\/api\/media\/[a-f0-9-]{36}$/);

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isFutureDate(date: string): boolean {
  return Boolean(date) && date > todayIsoDate();
}

export const constructionMilestoneSchema = z.object({
  key: z.enum(CONSTRUCTION_MILESTONES),
  status: z.enum(CONSTRUCTION_MILESTONE_STATUSES),
  completionDate: optionalDate.optional(),
  remarks: z.string().transform(sanitizeConstructionText).pipe(z.string().max(500)).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.completionDate && isFutureDate(value.completionDate)) {
    ctx.addIssue({
      code: 'custom',
      path: ['completionDate'],
      message: 'Milestone completion date cannot be in the future',
    });
  }
});

export const constructionUpdateSchema = z.object({
  id: shortText.min(1, 'Update ID is required'),
  updateDate: dateString,
  completedSlabs: z.number().int().min(0).max(300),
  overallProgress: z.number().min(0).max(100).optional(),
  currentStage: shortText,
  milestoneChanges: z.string().transform(sanitizeConstructionText).pipe(z.string().max(500)).optional(),
  description: descriptionText.optional(),
  photoUrls: z.array(mediaUrl).max(MAX_PHOTOS_PER_ENTRY).optional(),
  status: z.enum(['draft', 'published']),
}).strict().superRefine((value, ctx) => {
  if (isFutureDate(value.updateDate)) {
    ctx.addIssue({
      code: 'custom',
      path: ['updateDate'],
      message: 'Update date cannot be in the future',
    });
  }
});

export const towerConstructionProgressSchema = z.object({
  id: shortText.min(1, 'Tower progress ID is required'),
  phaseId: shortText,
  towerName: shortText.min(1, 'Tower or building name is required'),
  plannedSlabs: z.number().int().min(1, 'Planned slabs must be a positive integer').max(300).optional(),
  completedSlabs: z.number().int('Completed slabs must be a whole number').min(0, 'Completed slabs cannot be negative').max(300),
  currentStage: shortText,
  overallProgress: z.number().min(0, 'Progress must be between 0 and 100').max(100, 'Progress must be between 0 and 100').optional(),
  updateDate: optionalDate,
  nextMilestone: shortText.optional(),
  nextMilestoneDate: optionalDate.optional(),
  description: descriptionText.optional(),
  status: z.enum(['draft', 'published']),
  milestones: z.array(constructionMilestoneSchema).max(CONSTRUCTION_MILESTONES.length).optional(),
  photoUrls: z.array(mediaUrl).max(MAX_PHOTOS_PER_ENTRY).optional(),
  updates: z.array(constructionUpdateSchema).max(MAX_UPDATES_PER_TOWER).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.plannedSlabs !== undefined && value.completedSlabs > value.plannedSlabs) {
    ctx.addIssue({
      code: 'custom',
      path: ['completedSlabs'],
      message: 'Completed slabs cannot exceed planned slabs',
    });
  }
  if (value.updateDate && isFutureDate(value.updateDate)) {
    ctx.addIssue({
      code: 'custom',
      path: ['updateDate'],
      message: 'Progress update date cannot be in the future',
    });
  }
  const milestoneKeys = new Set<string>();
  (value.milestones || []).forEach((milestone, index) => {
    if (milestoneKeys.has(milestone.key)) {
      ctx.addIssue({
        code: 'custom',
        path: ['milestones', index, 'key'],
        message: 'Milestone must not be duplicated',
      });
    }
    milestoneKeys.add(milestone.key);
  });
  const updateIds = new Set<string>();
  (value.updates || []).forEach((update, index) => {
    if (updateIds.has(update.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['updates', index, 'id'],
        message: 'Update entry must not be duplicated',
      });
    }
    updateIds.add(update.id);
    if (value.plannedSlabs !== undefined && update.completedSlabs > value.plannedSlabs) {
      ctx.addIssue({
        code: 'custom',
        path: ['updates', index, 'completedSlabs'],
        message: 'Update completed slabs cannot exceed planned slabs',
      });
    }
  });
});

export const constructionProgressArraySchema = z
  .array(towerConstructionProgressSchema)
  .max(MAX_TOWERS_PER_PROJECT)
  .superRefine((towers, ctx) => {
    const ids = new Set<string>();
    const namesByPhase = new Set<string>();
    towers.forEach((tower, index) => {
      if (ids.has(tower.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'id'],
          message: 'Tower progress ID must be unique',
        });
      }
      ids.add(tower.id);
      const nameKey = `${tower.phaseId}::${tower.towerName.toLocaleLowerCase()}`;
      if (namesByPhase.has(nameKey)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'towerName'],
          message: 'A progress record already exists for this tower in this phase',
        });
      }
      namesByPhase.add(nameKey);
    });
  });

export type ConstructionMilestone = z.infer<typeof constructionMilestoneSchema>;
export type ConstructionUpdate = z.infer<typeof constructionUpdateSchema>;
export type TowerConstructionProgress = z.infer<typeof towerConstructionProgressSchema>;

export function defaultMilestones(): ConstructionMilestone[] {
  return CONSTRUCTION_MILESTONES.map((key) => ({
    key,
    status: 'not_started' as const,
  }));
}

export function createEmptyTowerProgress(phaseId = '', towerName = ''): TowerConstructionProgress {
  return {
    id: crypto.randomUUID(),
    phaseId,
    towerName,
    completedSlabs: 0,
    currentStage: '',
    updateDate: todayIsoDate(),
    status: 'draft',
    milestones: defaultMilestones(),
    photoUrls: [],
    updates: [],
  };
}
