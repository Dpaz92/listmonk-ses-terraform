locals {
  listmonk_fqdn = "${var.listmonk_subdomain}.${var.domain}"
}

data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

data "aws_iam_policy_document" "ec2_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "listmonk" {
  name               = "${var.name}-listmonk"
  assume_role_policy = data.aws_iam_policy_document.ec2_assume.json
}

# Session Manager instead of SSH keys.
resource "aws_iam_role_policy_attachment" "listmonk_ssm" {
  role       = aws_iam_role.listmonk.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "listmonk_secrets" {
  statement {
    actions = ["ssm:GetParameter"]
    resources = [
      aws_ssm_parameter.db_password.arn,
      aws_ssm_parameter.admin_password.arn,
    ]
  }

  statement {
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.this.arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${var.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "listmonk_secrets" {
  role   = aws_iam_role.listmonk.id
  policy = data.aws_iam_policy_document.listmonk_secrets.json
}

resource "aws_iam_instance_profile" "listmonk" {
  name = "${var.name}-listmonk"
  role = aws_iam_role.listmonk.name
}

resource "aws_instance" "listmonk" {
  ami                    = data.aws_ssm_parameter.al2023_arm64.value
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.listmonk.id]
  iam_instance_profile   = aws_iam_instance_profile.listmonk.name

  # IMDSv2 only, and not reachable from containers (hop limit 1).
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
    tags        = { Name = "${var.name}-listmonk", Snapshot = "${var.name}-daily" }
  }

  user_data_replace_on_change = true
  user_data = templatefile("${path.module}/templates/user-data.sh.tftpl", {
    region               = var.region
    compose_file         = file("${path.module}/../listmonk/compose.yml")
    caddyfile            = templatefile("${path.module}/templates/Caddyfile.tftpl", { fqdn = local.listmonk_fqdn, acme_email = var.acme_email })
    listmonk_version     = var.listmonk_version
    db_password_param    = aws_ssm_parameter.db_password.name
    admin_password_param = aws_ssm_parameter.admin_password.name
  })

  tags = { Name = "${var.name}-listmonk" }

  # The AMI parameter moves with every Amazon Linux release; patch in place with
  # `dnf upgrade` instead of replacing the instance (and its data) on every plan.
  lifecycle {
    ignore_changes = [ami]
  }
}

resource "aws_eip" "listmonk" {
  domain   = "vpc"
  instance = aws_instance.listmonk.id
  tags     = { Name = "${var.name}-listmonk" }
}

resource "aws_route53_record" "listmonk" {
  zone_id = var.route53_zone_id
  name    = local.listmonk_fqdn
  type    = "A"
  ttl     = 300
  records = [aws_eip.listmonk.public_ip]
}

# Daily snapshots of the volume that holds the Postgres data.
data "aws_iam_policy_document" "dlm_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "dlm" {
  name               = "${var.name}-dlm"
  assume_role_policy = data.aws_iam_policy_document.dlm_assume.json
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:${data.aws_partition.current.partition}:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "listmonk" {
  description        = "${var.name}: daily Listmonk volume snapshots"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["VOLUME"]
    target_tags = {
      Snapshot = "${var.name}-daily"
    }

    schedule {
      name      = "daily"
      copy_tags = true

      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["03:00"]
      }

      retain_rule {
        count = var.snapshot_retention_days
      }
    }
  }
}
