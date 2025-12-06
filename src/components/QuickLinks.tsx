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

import React from "react";

export const QuickLinks: React.FC = () => {
  return (
    <footer className="mt-6 pt-4 border-t-2 border-gray-200">
      <h3 className="text-sm font-semibold text-gray-600 mb-2">Quick Links</h3>
      <ul className="quick-links list-none p-0 m-0">
        <li className="py-1.5">
          <a
            href="https://developer.chrome.com/docs/extensions/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 hover:underline text-sm transition-colors"
          >
            Extensions Documentation
          </a>
        </li>
        <li className="py-1.5">
          <a
            href="https://developer.chrome.com/docs/webstore/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 hover:text-blue-800 hover:underline text-sm transition-colors"
          >
            Chrome Web Store
          </a>
        </li>
      </ul>
    </footer>
  );
};

