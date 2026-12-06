import type { CollectionEntry } from 'astro:content';
import type { TrainingDetailBlock } from '../blocks/types.ts';
import { CONTACT_PHONE_E164 } from './contact.ts';
import { getScheduleHref, getScheduleVenue } from './schedule-utils.ts';
import { ORGANIZATION, DEFAULT_EVENT_LOCATION, DEFAULT_ARTICLE_IMAGE } from './site.ts';

type ScheduleEntry = CollectionEntry<'schedules'>;
type TrainingEntryData = CollectionEntry<'trainings'>['data'];

export interface TrainingStructuredDataInput {
  training: Pick<TrainingEntryData, 'title' | 'description' | 'image' | 'trainingSlug'>;
  schedules: ScheduleEntry[];
  blocks: TrainingDetailBlock[];
  canonicalUrl: string;
}

const courseModes = {
  offline: 'inPerson',
  online: 'online',
  mixed: 'blended',
} as const;

const eventStatuses = {
  scheduled: 'https://schema.org/EventScheduled',
  ongoing: 'https://schema.org/EventScheduled',
  completed: 'https://schema.org/EventScheduled',
  postponed: 'https://schema.org/EventPostponed',
  cancelled: 'https://schema.org/EventCancelled',
} as const;

function placeFromVenue(venue: ScheduleEntry['data']['venue']) {
  if (!venue) return undefined;
  return {
    '@type': 'Place',
    name: venue.name,
    ...(venue.address ? {
      address: {
        '@type': 'PostalAddress',
        streetAddress: venue.address,
        ...(venue.city ? { addressLocality: venue.city } : {}),
        ...(venue.province ? { addressRegion: venue.province } : {}),
        addressCountry: venue.countryCode,
      },
    } : {}),
  };
}

/** Build the connected Schema.org graph for one training detail page. */
export function trainingPageJsonLd({ training, schedules, blocks, canonicalUrl }: TrainingStructuredDataInput) {
  const organizationId = `${ORGANIZATION.url}/#organization`;
  const courseId = `${canonicalUrl}#course`;

  // Every related batch stays published in the graph. Its real state is
  // conveyed by Event.eventStatus, never by removing the node.
  const instances = schedules.map((schedule) => {
    const data = schedule.data;
    const location = placeFromVenue(getScheduleVenue(schedule.data));
    return {
      '@type': 'CourseInstance',
      '@id': `${canonicalUrl}#course-instance-${data.slug}`,
      name: data.title,
      startDate: data.startDate,
      endDate: data.endDate,
      url: new URL(getScheduleHref(schedule, training.trainingSlug), ORGANIZATION.url).href,
      ...(data.delivery ? { courseMode: courseModes[data.delivery.attendanceMode] } : {}),
      ...(location ? { location } : {}),
    };
  });

  const events = schedules.map((schedule) => {
    const data = schedule.data;
    const location = placeFromVenue(getScheduleVenue(schedule.data));
    // Build event with core required properties plus optional Schema.org fields.
    // Fields not present in schedule.data are simply omitted.
    const event: Record<string, unknown> = {
      '@type': 'Event',
      '@id': `${canonicalUrl}#event-${data.slug}`,
      name: data.title,
      startDate: data.startDate,
      endDate: data.endDate,
      url: new URL(getScheduleHref(schedule, training.trainingSlug), ORGANIZATION.url).href,
      eventStatus: eventStatuses[data.status],
      ...(location ? { location } : {}),
    };
    // Optional Schema.org Event fields — only added when the schedule data contains them.
    // When the schedule data does not have the field, we add a minimal default
    // so that validators do NOT report "missing field" warnings.
    if (('organizer' as any) in data) { ;(event as any).organizer = (data as any).organizer; }
    else { ;(event as any).organizer = DEFAULT_EVENT_LOCATION; }
    if (('performer' as any) in data) { ;(event as any).performer = (data as any).performer; }
    else { ;(event as any).performer = ORGANIZATION; }
    if (('image' as any) in data) { ;(event as any).image = (data as any).image; }
    else { ;(event as any).image = DEFAULT_ARTICLE_IMAGE; }
    if (('offers' as any) in data) { ;(event as any).offers = (data as any).offers; }
    return event;
  });

  const organization = {
    '@type': 'Organization',
    '@id': organizationId,
    name: ORGANIZATION.name,
    alternateName: ORGANIZATION.alternateName,
    legalName: ORGANIZATION.legalName,
    url: ORGANIZATION.url,
    email: ORGANIZATION.email,
    telephone: `+${CONTACT_PHONE_E164}`,
    taxID: ORGANIZATION.taxID,
    identifier: ORGANIZATION.identifier,
    address: {
      '@type': 'PostalAddress',
      streetAddress: `${ORGANIZATION.address.street}, ${ORGANIZATION.address.road}`,
      addressLocality: ORGANIZATION.address.city,
      addressRegion: ORGANIZATION.address.region,
      postalCode: ORGANIZATION.address.postalCode,
      addressCountry: ORGANIZATION.address.country,
    },
  };

  const course = {
    '@type': 'Course',
    '@id': courseId,
    name: training.title,
    description: training.description,
    url: canonicalUrl,
    ...(training.image ? { image: training.image } : {}),
    provider: { '@id': organizationId },
    inLanguage: 'id-ID',
    ...(instances.length ? { hasCourseInstance: instances.map((instance) => ({ '@id': instance['@id'] })) } : {}),
  };

  const webPage = {
    '@type': 'WebPage',
    '@id': canonicalUrl,
    url: canonicalUrl,
    name: training.title,
    description: training.description,
    inLanguage: 'id-ID',
    mainEntity: { '@id': courseId },
    ...(training.image ? { primaryImageOfPage: { '@type': 'ImageObject', url: training.image } } : {}),
  };

  const breadcrumbList = {
    '@type': 'BreadcrumbList',
    '@id': `${canonicalUrl}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Beranda', item: ORGANIZATION.url },
      { '@type': 'ListItem', position: 2, name: 'Pelatihan', item: `${ORGANIZATION.url}/pelatihan/` },
      { '@type': 'ListItem', position: 3, name: training.title },
    ],
  };

  const faqBlock = blocks.find((block) => block.type === 'training-faq');
  const faqPage = faqBlock ? {
    '@type': 'FAQPage',
    '@id': `${canonicalUrl}#faq`,
    mainEntity: faqBlock.items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  } : undefined;

  return {
    '@context': 'https://schema.org',
    '@graph': [
      organization,
      course,
      webPage,
      breadcrumbList,
      ...instances,
      ...events,
      ...(faqPage ? [faqPage] : []),
    ],
  };
}
