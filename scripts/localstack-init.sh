#!/bin/sh
# Private bucket with default KMS encryption, mirroring the AWS setup.
set -e
awslocal s3api create-bucket --bucket petauto-local --create-bucket-configuration LocationConstraint=il-central-1 || true
awslocal s3api put-public-access-block --bucket petauto-local \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
KEY_ID=$(awslocal kms create-key --query KeyMetadata.KeyId --output text)
awslocal kms create-alias --alias-name alias/petauto-local --target-key-id "$KEY_ID" || true
awslocal s3api put-bucket-encryption --bucket petauto-local --server-side-encryption-configuration \
  "{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"aws:kms\",\"KMSMasterKeyID\":\"alias/petauto-local\"}}]}"
