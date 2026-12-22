import type {CSSProperties, HTMLAttributes, JSX, ReactNode} from 'react';

/** Props of the React Bits SpotlightCard component (SpotlightCard.jsx). */
export interface SpotlightCardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'style'> {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties & Record<`--${string}`, string | number>;
  spotlightColor?: string;
  intensity?: number;
  spotlightSize?: number;
  softness?: number;
  shape?: 'circle' | 'beam';
  borderGlow?: number;
  proximity?: number;
  smoothing?: number;
  ambient?: boolean;
  flare?: boolean;
  grain?: number;
  theme?: 'dark' | 'light';
}

declare function SpotlightCard(props: SpotlightCardProps): JSX.Element;
export default SpotlightCard;
