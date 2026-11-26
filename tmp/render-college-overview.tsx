import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OverviewTab } from '../client/src/app/platform/colleges/[id]/Overview';
import type { CollegeDetail, CollegeOverview } from '../client/src/lib/platform';

export function render(college: CollegeDetail, overview: CollegeOverview) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } } });
  client.setQueryData(['platform', 'college', college.id, 'overview'], overview);
  const markup = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(OverviewTab, { college, onNavigate: () => {} })));
  client.clear();
  return markup;
}
