import type {CSSProperties, JSX, ReactNode} from 'react';

/** Props of the React Bits GlareHover component (GlareHover.jsx). */
export interface GlareHoverProps {
  width?: string;
  height?: string;
  background?: string;
  borderRadius?: string;
  borderColor?: string;
  children?: ReactNode;
  glareColor?: string;
  glareOpacity?: number;
  glareAngle?: number;
  glareSize?: number;
  softness?: number;
  variant?: 'streak' | 'twin' | 'sheen';
  blendMode?: CSSProperties['mixBlendMode'];
  rimGlint?: boolean;
  mode?: 'hover' | 'follow' | 'click' | 'loop';
  transitionDuration?: number;
  interval?: number;
  playOnce?: boolean;
  intro?: boolean;
  className?: string;
  style?: CSSProperties;
}

declare function GlareHover(props: GlareHoverProps): JSX.Element;
export default GlareHover;
