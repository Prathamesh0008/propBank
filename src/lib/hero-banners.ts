export const HERO_DEFAULT_IMAGES=[
 {src:'/images/hero/villa-pool-wide.webp',alt:'Luxury modern villa and swimming pool at sunset',desktop:'62% 0%',mobile:'64% 18%'},
 {src:'/images/hero/residential-towers-wide.webp',alt:'Contemporary residential towers against a bright skyline',desktop:'48% 20%',mobile:'43% 18%'},
 {src:'/images/hero/urban-residences.webp',alt:'Contemporary urban residential buildings with glass balconies',desktop:'50% 0%',mobile:'52% 35%'},
 {src:'/images/hero/luxury-residence.webp',alt:'Luxury hillside residence with glass terraces and an infinity pool',desktop:'45% 0%',mobile:'42% 12%'},
];
export type HeroSlide={id:string;imageUrl:string;propertyId:string;active:boolean;imageVersion:number;order:number;updatedAt?:string;updatedBy?:string;propertyLabel?:string;propertyImage?:boolean};
export type PublicHeroSlide={id:string;imageUrl:string;title:string;href:string;desktop?:string;mobile?:string};
