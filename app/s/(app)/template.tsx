import {PageEnter} from '@/components/shell/PageEnter';

/** Re-mounted on every navigation, so each page change plays the enter transition (D-120). */
export default function Template({children}: {children: React.ReactNode}) {
  return <PageEnter fill>{children}</PageEnter>;
}
