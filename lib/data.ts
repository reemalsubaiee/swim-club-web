/* Swim Club data: seasons, shifts, age groups and prices (KD per week).
   Sample values taken from the Expo app (Class 2). Edit them here. */

export type IconName = 'snow' | 'sprout' | 'sun' | 'moon' | 'star';
export type PeriodId = 'p1' | 'p2' | 'full';

export interface Period { id: PeriodId; name: string; start: string; end: string; weeks: number }
export interface Season { id: string; name: string; year: number; icon: IconName; key: 'winter' | 'spring' | 'summer'; tag: string; tagTone: 'success' | 'warning'; periods: Period[] }
export interface Shift { id: string; name: string; dayLabel: string; time: string; icon: IconName }
export interface Group { id: string; key: 'tadpoles' | 'minnows' | 'dolphins' | 'sharks'; name: string; min: number; max: number; focus: string; mins: number; weekly: number; pool: string }

/** Children per class (one age group, one shift, one period). */
export const CAP = 8;
/** Most children one parent can add in a single booking. */
export const MAX_KIDS = 6;

export const SEASONS: Season[] = [
  { id: 'win27', name: 'Winter', year: 2027, icon: 'snow', key: 'winter', tag: 'Booking open', tagTone: 'success',
    periods: [
      { id: 'p1', name: 'Period 1', start: '2027-01-03', end: '2027-02-13', weeks: 6 },
      { id: 'p2', name: 'Period 2', start: '2027-02-14', end: '2027-03-27', weeks: 6 },
      { id: 'full', name: 'Full season', start: '2027-01-03', end: '2027-03-27', weeks: 12 } ] },
  { id: 'spr27', name: 'Spring', year: 2027, icon: 'sprout', key: 'spring', tag: 'Booking open', tagTone: 'success',
    periods: [
      { id: 'p1', name: 'Period 1', start: '2027-04-04', end: '2027-05-15', weeks: 6 },
      { id: 'p2', name: 'Period 2', start: '2027-05-16', end: '2027-06-26', weeks: 6 },
      { id: 'full', name: 'Full season', start: '2027-04-04', end: '2027-06-26', weeks: 12 } ] },
  { id: 'sum27', name: 'Summer', year: 2027, icon: 'sun', key: 'summer', tag: 'Early bird', tagTone: 'warning',
    periods: [
      { id: 'p1', name: 'July', start: '2027-07-04', end: '2027-07-31', weeks: 4 },
      { id: 'p2', name: 'August', start: '2027-08-01', end: '2027-08-28', weeks: 4 },
      { id: 'full', name: 'Full summer', start: '2027-07-04', end: '2027-08-28', weeks: 8 } ] },
];

export const SHIFTS: Shift[] = [
  { id: 'aft', name: 'Afternoon', dayLabel: 'Sun & Tue', time: '16:30', icon: 'sun' },
  { id: 'eve', name: 'Evening', dayLabel: 'Mon & Wed', time: '18:00', icon: 'moon' },
  { id: 'wkd', name: 'Weekend', dayLabel: 'Fri & Sat', time: '10:00', icon: 'star' },
];

export const GROUPS: Group[] = [
  { id: 'tad', key: 'tadpoles', name: 'Tadpoles', min: 3, max: 5, focus: 'Water confidence & play', mins: 30, weekly: 6, pool: 'Learner pool' },
  { id: 'min', key: 'minnows', name: 'Minnows', min: 6, max: 8, focus: 'Learn to swim', mins: 45, weekly: 7, pool: 'Learner pool' },
  { id: 'dol', key: 'dolphins', name: 'Dolphins', min: 9, max: 12, focus: 'Strokes & technique', mins: 45, weekly: 7.5, pool: 'Main pool' },
  { id: 'sha', key: 'sharks', name: 'Sharks', min: 13, max: 17, focus: 'Squad & fitness', mins: 60, weekly: 8.5, pool: 'Main pool' },
];

/** Sample: seats already taken by other families. A real app reads these from the club's server. */
export const FULL_SAMPLE: Record<string, number> = {
  'win27|p1|aft|dol': 8, 'win27|p1|eve|min': 8, 'win27|p2|aft|tad': 8, 'spr27|p1|wkd|sha': 8, 'sum27|p1|aft|min': 8,
};

export const season = (id: string) => SEASONS.find(s => s.id === id)!;
export const group = (id: string) => GROUPS.find(g => g.id === id)!;
export const shift = (id: string) => SHIFTS.find(s => s.id === id)!;
export const periodOf = (sId: string, pId: string) => season(sId).periods.find(p => p.id === pId)!;
