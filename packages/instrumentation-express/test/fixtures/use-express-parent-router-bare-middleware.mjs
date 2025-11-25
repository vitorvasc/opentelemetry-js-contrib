/*
 * Copyright The OpenTelemetry Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { promisify } from 'util';
import { createTestNodeSdk } from '@opentelemetry/contrib-test-utils';

import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '../../build/src/index.js';

const sdk = createTestNodeSdk({
  serviceName: 'use-express-parent-router-bare-middleware',
  instrumentations: [new HttpInstrumentation(), new ExpressInstrumentation()],
});

sdk.start();

import express from 'express';
import * as http from 'http';

const app = express();

app.use(async function simpleMiddleware(req, res, next) {
  // Wait a short delay to ensure this "middleware - ..." span clearly starts
  // before the "router - ..." span. The test rely on a start-time-based sort
  // of the produced spans. If they start in the same millisecond, then tests
  // can be flaky.
  await promisify(setTimeout)(10);
  next();
});

// Create parent router with validateETagMiddleware as bare middleware
const apiRouter = express.Router();

apiRouter.use(async function validateETagMiddleware(req, res, next) {
  // Wait a short delay to ensure this "middleware - ..." span clearly starts
  // before the nested "router - ..." span.
  await promisify(setTimeout)(10);

  if (req.headers['if-none-match'] === '12345-abcdef') {
    res.status(304).end();
    return;
  }
  next();
});

// Create nested router with actual route
const usersRouter = express.Router();
usersRouter.get('/users', (req, res) => {
  res.json({ users: [] });
});

// Mount nested router within parent router
apiRouter.use('/api', usersRouter);

// Mount parent router on app
app.use(apiRouter);

const server = http.createServer(app);
await new Promise(resolve => server.listen(0, resolve));
const port = server.address().port;

await new Promise(resolve => {
  http.get(
    `http://localhost:${port}/api/users`,
    { headers: { 'if-none-match': '12345-abcdef' } },
    res => {
      res.resume();
      res.on('end', data => {
        resolve(data);
      });
    }
  );
});

await new Promise(resolve => server.close(resolve));
await sdk.shutdown();
