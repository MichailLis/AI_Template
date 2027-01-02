import { useParams } from 'react-router-dom';

import { SaasAttempt } from '@/widgets/saas-attempt';

export function SaasAttemptPage() {
  const { code = '' } = useParams();
  return <SaasAttempt key={code} code={code} />;
}

export default SaasAttemptPage;
