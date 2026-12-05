export type EventItem = {
  slug: string;
  category: 'concert' | 'campus';
  title: string;
  artist: string;
  date: string;
  venue: string;
  city: string;
  address?: string;
  ledger?: string;
  /** SeatMap contract: present when the event has pick-your-seat. */
  seatMap?: string;
  blindSale?: string;
  price?: string;
  featured?: boolean;
  image: string;
  open: boolean;
};
