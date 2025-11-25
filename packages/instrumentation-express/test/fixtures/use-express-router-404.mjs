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
  serviceName: 'use-express-router-404',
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

const apiRouter = express.Router();
const usersRouter = express.Router();

usersRouter.get('/users', (req, res, next) => {
  res.json({ users: [ ] });
  res.end();
});

apiRouter.use('/api', usersRouter);

app.use(apiRouter);

const server = http.createServer(app);
await new Promise(resolve => server.listen(0, resolve));
const port = server.address().port;

// Make request to non-existing route within the router mount
// This should produce a 404 with NO http.route attribute on the span
await new Promise(resolve => {
  http.get(`http://localhost:${port}/api/nonexistent`, res => {
    res.resume();
    res.on('end', data => {
      resolve(data);
    });
  });
});

await new Promise(resolve => server.close(resolve));
await sdk.shutdown();
