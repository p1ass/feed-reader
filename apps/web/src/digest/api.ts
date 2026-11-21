import {
  FrontPageArrangement,
  type FrontPageRequest,
} from '@feed-reader/shared/front-page'
import { request } from '../ui/request.ts'

export const api = {
  frontPage: (req: FrontPageRequest) =>
    request(FrontPageArrangement, '/front-page', {
      method: 'POST',
      body: req,
    }),
}
