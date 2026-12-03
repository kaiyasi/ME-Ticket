export type EventItem = {
  slug: string;
  category: 'concert' | 'campus';
  title: string;
  artist: string;
  date: string;
  venue: string;
  city: string;
  address?: string;
  price?: string;
  featured?: boolean;
  image: string;
  open: boolean;
};
