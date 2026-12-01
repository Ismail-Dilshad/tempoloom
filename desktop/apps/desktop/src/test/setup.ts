import '@testing-library/jest-dom/vitest';
import {afterEach} from 'vitest';
import {cleanup} from '@testing-library/react';

// each test starts from an empty page (automatic only when Vitest globals are on)
afterEach(cleanup);
