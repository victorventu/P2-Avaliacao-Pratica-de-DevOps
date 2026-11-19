terraform {
  required_providers {
    libvirt = {
      source  = "dmacvicar/libvirt"
      version = "~> 0.8.1"
    }
  }
}

provider "libvirt" {
  uri = "qemu:///system"
}

variable "base_image" {
  description = "Imagem cloud do Ubuntu 24.04 (qcow2/img)"
  default     = "/var/lib/libvirt/images/noble-server-cloudimg-amd64.img"
}

variable "ssh_public_key_path" {
  default = "~/.ssh/id_rsa.pub"
}

locals {
  vms = {
    devops-1 = { ip = "192.168.122.71" } # VM1 - aplicação web
    devops-2 = { ip = "192.168.122.10" } # VM2 - API + MySQL
  }
}

resource "libvirt_volume" "base" {
  name   = "ubuntu-base.qcow2"
  pool   = "default"
  source = var.base_image
  format = "qcow2"
}

resource "libvirt_volume" "disk" {
  for_each       = local.vms
  name           = "${each.key}.qcow2"
  pool           = "default"
  base_volume_id = libvirt_volume.base.id
  size           = 10737418240 # 10 GiB
}

resource "libvirt_cloudinit_disk" "init" {
  for_each = local.vms
  name     = "${each.key}-init.iso"
  pool     = "default"

  user_data = templatefile("${path.module}/cloud_init.cfg", {
    hostname = each.key
    ssh_key  = trimspace(file(pathexpand(var.ssh_public_key_path)))
  })

  network_config = <<-EOT
    version: 2
    ethernets:
      id0:
        match:
          name: "en*"
        addresses:
          - ${each.value.ip}/24
        routes:
          - to: default
            via: 192.168.122.1
        nameservers:
          addresses: [8.8.8.8, 1.1.1.1]
  EOT
}

resource "libvirt_domain" "vm" {
  for_each  = local.vms
  name      = each.key
  memory    = 2048
  vcpu      = 2
  cloudinit = libvirt_cloudinit_disk.init[each.key].id

  network_interface {
    network_name = "default"
  }

  disk {
    volume_id = libvirt_volume.disk[each.key].id
  }

  console {
    type        = "pty"
    target_port = "0"
    target_type = "serial"
  }

  graphics {
    type        = "spice"
    listen_type = "address"
    autoport    = true
  }
}

output "ips" {
  value = { for k, v in local.vms : k => v.ip }
}
