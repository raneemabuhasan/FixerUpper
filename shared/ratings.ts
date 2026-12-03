// A resident's star rating and written feedback on a finished repair (Dev 3).
export interface JobRating {
  stars: number;
  feedback: string | null;
  ratedAt: string;
}

export interface JobRatingInput {
  stars: number;
  feedback?: string;
}

export interface RatingSummary {
  count: number;
  // null when nothing has been rated yet.
  average: number | null;
  // How many ratings gave each star count, 1 to 5.
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  byTechnician: { technicianId: string | null; name: string; count: number; average: number }[];
  recent: {
    ticketId: string;
    title: string;
    residentName: string;
    residentUnit: string;
    technicianName: string | null;
    stars: number;
    feedback: string | null;
    ratedAt: string;
  }[];
}
