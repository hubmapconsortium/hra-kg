export DEFAULT_PURL_IRI="https://purl.humanatlas.io/"
export DEFAULT_LOD_IRI="https://lod.humanatlas.io/"
export DEFAULT_CDN_IRI="https://cdn.humanatlas.io/digital-objects/"

# Deploy targets (leave unset to skip). scripts/80-deploy.sh uses the CDN settings;
# scripts/81-deploy-open-data.sh and the release-bundle jobs also use the open data bucket.
# export CDN_S3_BUCKET="s3://cdn-humanatlas-io/digital-objects/"
# export CDN_DISTRIBUTION_ID="..."
# export OPEN_DATA_BUCKET="s3://human-reference-atlas"
# export OPEN_DATA_PROFILE="hra-opendata"
