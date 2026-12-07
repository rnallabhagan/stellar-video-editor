import type {
  BeatGrid,
  Track,
  TrackCredit,
  TrackMood,
} from '../../types/music';

import everythingIsGroovy from './grids/komiku-everything-is-groovy.json';
import weHaveToDanceTogether from './grids/komiku-we-have-to-dance-together.json';
import popCity from './grids/komiku-pop-city.json';
import theJourneyBegins from './grids/komiku-the-journey-begins.json';
import road1Chill from './grids/komiku-road-1-chill.json';
import road3Chill from './grids/komiku-road-3-chill.json';
import projectorScreen from './grids/holizna-projector-screen.json';
import shimmer from './grids/holizna-shimmer.json';
import washedUp from './grids/holizna-washed-up.json';
import orbsInAPhoto from './grids/holizna-orbs-in-a-photo.json';

/**
 * Bundled music (§14b): free tracks, CC0 only so far, full length,
 * converted to 128 kbps AAC. Audio lives in
 * android/app/src/main/assets/music/<id>.m4a, beat grids in ./grids
 * (`yarn beats`). Licenses were re-checked on each source page when the
 * tracks were downloaded (2026-11-13). Moods come from the source tags.
 */

const CC0 = 'https://creativecommons.org/publicdomain/zero/1.0/';
const FMA = 'https://freemusicarchive.org/music';

function cc0(artist: string, sourceUrl: string): TrackCredit {
  return {
    artist,
    license: 'CC0 1.0',
    licenseUrl: CC0,
    sourceUrl,
    modified: false,
  };
}

function bundled(
  grid: BeatGrid,
  title: string,
  mood: TrackMood,
  credit: TrackCredit,
): Track {
  return {
    id: grid.id,
    title,
    bpm: grid.bpm,
    beats: grid.beats,
    downbeats: grid.downbeats,
    durationSec: grid.durationSec,
    audioUri: `asset:///music/${grid.id}.m4a`,
    mood,
    credit,
  };
}

const KOMIKU = `${FMA}/Komiku/Helice_Awesome_Dance_Adventure_`;
const HOLIZNA = `${FMA}/holiznacc0`;

/** In the order the music picker shows them (within each mood). */
export const CATALOG: readonly Track[] = [
  bundled(
    everythingIsGroovy,
    'Everything is groovy',
    'upbeat',
    cc0('Komiku', `${KOMIKU}/everything-is-groovy-how-to-move-your-body/`),
  ),
  bundled(
    weHaveToDanceTogether,
    'We have to dance TOGETHER',
    'upbeat',
    cc0('Komiku', `${KOMIKU}/we-have-to-dance-together/`),
  ),
  bundled(popCity, 'Pop City', 'upbeat', cc0('Komiku', `${KOMIKU}/pop-city/`)),
  bundled(
    theJourneyBegins,
    'The journey begins',
    'upbeat',
    cc0('Komiku', `${KOMIKU}/the-journey-begins/`),
  ),
  bundled(
    projectorScreen,
    'Projector Screen',
    'chill',
    cc0(
      'HoliznaCC0',
      `${HOLIZNA}/public-domain-lofi/projector-screen-lofi-happy-mp3/`,
    ),
  ),
  bundled(
    shimmer,
    'Shimmer',
    'chill',
    cc0('HoliznaCC0', `${HOLIZNA}/public-domain-lofi/shimmer-lofi-chill/`),
  ),
  bundled(
    road1Chill,
    'Road 1 Chill',
    'chill',
    cc0('Komiku', `${KOMIKU}/road-1-chill/`),
  ),
  bundled(
    road3Chill,
    'Road 3 Chill',
    'chill',
    cc0('Komiku', `${KOMIKU}/road-3-chill/`),
  ),
  bundled(
    washedUp,
    'Washed Up',
    'chill',
    cc0('HoliznaCC0', `${HOLIZNA}/ocean-memory-lo-fi-chill/washed-up/`),
  ),
  bundled(
    orbsInAPhoto,
    'Orbs In A Photo',
    'chill',
    cc0(
      'HoliznaCC0',
      `${HOLIZNA}/public-domain-lofi/orbs-in-a-photo-lofi-chill-mp3/`,
    ),
  ),
];
