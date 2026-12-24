import { registerConfigSection } from '#/app/config/configSectionContributions';

import { AutoReviewConfigSchema } from './autoReviewConfig';

export {
  AUTO_REVIEW_INHERIT_MODEL,
  AutoReviewConfigSchema,
  type AutoReviewConfig,
} from './autoReviewConfig';

export const AUTO_REVIEW_SECTION = 'autoReview';

registerConfigSection(AUTO_REVIEW_SECTION, AutoReviewConfigSchema);
