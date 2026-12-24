import Link from 'next/link';
import { Page, PageTitle } from '@/components/ui';

export default function NotFound() {
  return (
    <Page mood="night">
      <PageTitle lead="There is no page at this address.">You have wandered into the woods</PageTitle>
      <Link href="/" className="btn btn-ember">Back to the village</Link>
    </Page>
  );
}
