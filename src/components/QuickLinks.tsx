// Copyright 2022 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import React from 'react';
import { buttonVariants } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

export const QuickLinks: React.FC = () => {
  return (
    <footer className="mt-6">
      <Separator className="mb-4" />
      <h3 className="text-muted-foreground mb-2 text-sm font-semibold">
        Quick Links
      </h3>
      <ul className="quick-links m-0 list-none p-0">
        <li className="py-1">
          <a
            href="https://developer.chrome.com/docs/extensions/"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: 'link' }), 'h-auto px-0')}
          >
            Extensions Documentation
          </a>
        </li>
        <li className="py-1">
          <a
            href="https://developer.chrome.com/docs/webstore/"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: 'link' }), 'h-auto px-0')}
          >
            Chrome Web Store
          </a>
        </li>
      </ul>
    </footer>
  );
};
